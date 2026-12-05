from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile, status
from sqlalchemy.exc import IntegrityError
from starlette.concurrency import run_in_threadpool

from app.api.deps import (
    get_chat_message_repository,
    get_current_user,
    get_appointment_repository,
    get_notification_service,
    get_file_storage,
)
from app.api.ws_chat import manager
from app.config import settings
from app.core.rate_limit import InMemoryRateLimiter
from app.models import User
from app.repositories.appointment_repository import AppointmentRepository
from app.repositories.chat_message_repository import ChatMessageRepository
from app.schemas.chat import (
    ChatInboxResponse,
    ChatMessageCreate,
    ChatMessageListResponse,
    ChatMessageResponse,
    ChatParticipant,
    ChatRoomResponse,
)
from app.services.chat_service import (
    ChatForbiddenError,
    ChatAttachmentConflict,
    ChatNotFoundError,
    ChatService,
    ChatValidationError,
)
from app.services.file_storage import FileStorage
from app.services.notification_service import NotificationService

router = APIRouter(tags=["chat"])
CurrentUser = Annotated[User, Depends(get_current_user)]
Appointments = Annotated[AppointmentRepository, Depends(get_appointment_repository)]
Messages = Annotated[ChatMessageRepository, Depends(get_chat_message_repository)]
Notifications = Annotated[NotificationService, Depends(get_notification_service)]
Storage = Annotated[FileStorage, Depends(get_file_storage)]
attachment_limiter = InMemoryRateLimiter(
    settings.CHAT_RATE_LIMIT_MESSAGES, settings.CHAT_RATE_LIMIT_WINDOW_SECONDS
)


@router.get("/chats/appointments", response_model=ChatInboxResponse)
def list_appointment_chats(user: CurrentUser, appointments: Appointments,
                           page: int = Query(default=1, ge=1),
                           page_size: int = Query(default=20, ge=1, le=100)):
    if user.role.value not in ("patient", "professional"):
        raise HTTPException(status_code=403, detail="Chat is for appointment participants only")
    rows, total = appointments.list_chat_rooms(user.id, (page - 1) * page_size, page_size)
    return ChatInboxResponse(chats=rows, total=total, page=page, page_size=page_size)


def get_chat_service(
    appointments: Appointments, messages: Messages, notifications: Notifications
) -> ChatService:
    return ChatService(
        appointments,
        messages,
        settings.CHAT_MESSAGE_MAX_LENGTH,
        notifications,
    )


def _message_response(message) -> ChatMessageResponse:
    return ChatMessageResponse(
        id=message.id,
        appointment_id=message.appointment_id,
        sender_id=message.sender_id,
        content=message.content,
        created_at=message.sent_at,
        file_name=message.file_name,
        content_type=message.content_type,
        file_size=message.file_size,
    )


def _translate(error: Exception) -> HTTPException:
    if isinstance(error, ChatNotFoundError):
        return HTTPException(status_code=404, detail=str(error))
    if isinstance(error, ChatForbiddenError):
        return HTTPException(status_code=403, detail=str(error))
    return HTTPException(status_code=422, detail=str(error))


@router.get("/appointments/{appointment_id}/chat", response_model=ChatRoomResponse)
def get_chat_room(
    appointment_id: UUID,
    user: CurrentUser,
    service: Annotated[ChatService, Depends(get_chat_service)],
):
    try:
        appointment = service.get_room_access(appointment_id, user)
        return ChatRoomResponse(
            appointment_id=appointment.id,
            participants=[
                ChatParticipant(id=appointment.patient_id, role="patient"),
                ChatParticipant(id=appointment.professional_id, role="professional"),
            ],
            can_write=service.can_write(appointment),
            status=appointment.status,
        )
    except (ChatNotFoundError, ChatForbiddenError) as error:
        raise _translate(error) from error


@router.get("/appointments/{appointment_id}/chat/messages", response_model=ChatMessageListResponse)
def list_chat_messages(
    appointment_id: UUID,
    user: CurrentUser,
    service: Annotated[ChatService, Depends(get_chat_service)],
    limit: int = Query(default=50, ge=1, le=100),
    before_id: UUID | None = None,
    after_id: UUID | None = None,
):
    try:
        messages = service.list_messages(appointment_id, user, limit, before_id, after_id)
        return ChatMessageListResponse(messages=[_message_response(message) for message in messages])
    except (ChatNotFoundError, ChatForbiddenError) as error:
        raise _translate(error) from error


@router.post(
    "/appointments/{appointment_id}/chat/messages",
    response_model=ChatMessageResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_chat_message(
    appointment_id: UUID,
    data: ChatMessageCreate,
    user: CurrentUser,
    service: Annotated[ChatService, Depends(get_chat_service)],
):
    try:
        return _message_response(service.save_message(appointment_id, user, data.content))
    except (ChatNotFoundError, ChatForbiddenError, ChatValidationError) as error:
        raise _translate(error) from error


@router.post(
    "/appointments/{appointment_id}/chat/attachments",
    response_model=ChatMessageResponse,
    status_code=status.HTTP_201_CREATED,
)
async def upload_chat_attachment(
    appointment_id: UUID,
    user: CurrentUser,
    service: Annotated[ChatService, Depends(get_chat_service)],
    storage: Storage,
    message_id: Annotated[UUID, Form()],
    file: Annotated[UploadFile, File()],
    content: Annotated[str, Form(max_length=2000)] = "",
):
    if not attachment_limiter.allow(f"{user.id}:{appointment_id}"):
        raise HTTPException(429, detail="CHAT_RATE_LIMITED")

    def save():
        return _message_response(service.save_attachment(appointment_id, user, message_id, content, file, storage))

    try:
        message = await run_in_threadpool(save)
    except (ChatAttachmentConflict, IntegrityError) as error:
        raise HTTPException(409, detail="CHAT_REQUEST_CONFLICT") from error
    except (ChatNotFoundError, ChatForbiddenError, ChatValidationError) as error:
        raise _translate(error) from error
    await manager.broadcast(appointment_id, {"type": "message", **message.model_dump(mode="json")})
    return message


@router.get("/appointments/{appointment_id}/chat/messages/{message_id}/file")
def download_chat_attachment(
    appointment_id: UUID,
    message_id: UUID,
    user: CurrentUser,
    service: Annotated[ChatService, Depends(get_chat_service)],
    storage: Storage,
):
    try:
        message = service.get_attachment(appointment_id, message_id, user)
        if not storage.exists(message.file_key):
            raise FileNotFoundError
        return storage.download(
            message.file_key, message.file_name, media_type=message.content_type,
            headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"},
        )
    except (ChatNotFoundError, ChatForbiddenError) as error:
        raise _translate(error) from error
    except FileNotFoundError as error:
        raise HTTPException(404, detail="CHAT_FILE_NOT_FOUND") from error
