# Servicio de chat: valida acceso a salas, permite enviar mensajes y lista el historial de conversaciones.
from io import BytesIO
from pathlib import PurePosixPath
from uuid import UUID, uuid4

from starlette.datastructures import UploadFile

from app.config import settings
from app.models import Appointment, AppointmentStatus, AppointmentType, ChatMessage, User, UserRole
from app.repositories.appointment_repository import AppointmentRepository
from app.repositories.chat_message_repository import ChatMessageRepository
from app.services.file_storage import FileStorage
from app.services.notification_service import NotificationService


MAX_CHAT_MESSAGE_LENGTH = 2000
ATTACHMENT_FORMATS = {
    "application/pdf": ("pdf", b"%PDF-"),
    "image/png": ("png", b"\x89PNG\r\n\x1a\n"),
    "image/jpeg": ("jpg", b"\xff\xd8\xff"),
}


class ChatNotFoundError(Exception):
    pass


class ChatForbiddenError(Exception):
    pass


class ChatValidationError(Exception):
    pass


class ChatAttachmentConflict(Exception):
    pass


class ChatService:
    def __init__(
        self,
        appointments: AppointmentRepository,
        messages: ChatMessageRepository | None = None,
        max_message_length: int = MAX_CHAT_MESSAGE_LENGTH,
        notifications: NotificationService | None = None,
    ):
        self.appointments = appointments
        self.messages = messages
        self.max_message_length = max_message_length
        self.notifications = notifications

    def get_room_access(self, appointment_id: UUID, user: User, *, lock: bool = False) -> Appointment:
        appointment = (self.appointments.lock_appointment(appointment_id) if lock
                       else self.appointments.get_appointment(appointment_id))
        if appointment is None:
            raise ChatNotFoundError("Appointment not found")
        if appointment.type != AppointmentType.VIDEO:
            raise ChatForbiddenError("Chat is only available for video consultations")
        if not getattr(user, "is_active", True):
            raise ChatForbiddenError("User is inactive")
        if user.id not in (appointment.patient_id, appointment.professional_id):
            raise ChatForbiddenError("User does not participate in this appointment")
        expected_role = UserRole.PATIENT if user.id == appointment.patient_id else UserRole.PROFESSIONAL
        if user.role != expected_role:
            raise ChatForbiddenError("User role does not match appointment participation")
        if appointment.status not in (AppointmentStatus.CONFIRMED, AppointmentStatus.COMPLETED):
            raise ChatForbiddenError("Chat is unavailable for this appointment status")
        return appointment

    def can_write(self, appointment: Appointment, now=None) -> bool:
        if appointment.status != AppointmentStatus.CONFIRMED:
            return False
        if now is None:
            from datetime import datetime, timezone
            now = datetime.now(timezone.utc)
        start = appointment.start_time
        return start <= now <= appointment.end_time

    def save_message(self, appointment_id: UUID, sender: User, content: str) -> ChatMessage:
        appointment = self.get_room_access(appointment_id, sender)
        if not self.can_write(appointment):
            raise ChatForbiddenError("Chat is not writable")
        normalized = content.strip()
        if not normalized:
            raise ChatValidationError("Message content cannot be empty")
        if len(normalized) > self.max_message_length:
            raise ChatValidationError("Message content is too long")
        if self.messages is None:
            raise RuntimeError("Chat message repository is required")
        message = self.messages.create(
            ChatMessage(appointment_id=appointment.id, sender_id=sender.id, content=normalized)
        )
        self._notify(appointment, sender)
        return message

    def save_attachment(
        self, appointment_id: UUID, sender: User, message_id: UUID, content: str,
        upload: UploadFile, storage: FileStorage,
    ) -> ChatMessage:
        appointment = self.get_room_access(appointment_id, sender, lock=True)
        normalized = content.strip()
        if len(normalized) > self.max_message_length:
            raise ChatValidationError("Message content is too long")
        previous = self.messages.get_for_appointment(appointment_id, message_id)
        if previous is not None:
            if previous.sender_id != sender.id or previous.content != normalized or not previous.file_key:
                raise ChatAttachmentConflict("CHAT_REQUEST_CONFLICT")
            return previous
        if not self.can_write(appointment):
            raise ChatForbiddenError("Chat is not writable")

        limit = settings.APPOINTMENT_CHAT_MAX_FILE_SIZE_BYTES
        payload = upload.file.read(limit + 1)
        if not payload or len(payload) > limit:
            raise ChatValidationError("CHAT_FILE_TOO_LARGE_OR_EMPTY")
        file_format = ATTACHMENT_FORMATS.get(upload.content_type)
        if file_format is None or not payload.startswith(file_format[1]):
            raise ChatValidationError("CHAT_FILE_TYPE_INVALID")
        extension = file_format[0]
        fallback_name = f"adjunto.{extension}"
        filename = PurePosixPath((upload.filename or fallback_name).replace("\\", "/")).name
        key = f"appointment-chats/{appointment_id}/{uuid4()}.{extension}"
        try:
            storage.save(BytesIO(payload), key, limit)
            message = self.messages.create(ChatMessage(
                id=message_id, appointment_id=appointment_id, sender_id=sender.id,
                content=normalized, file_key=key, file_name=(filename or fallback_name)[:150],
                content_type=upload.content_type, file_size=len(payload),
            ))
            self._notify(appointment, sender)
            self.messages.session.commit()
        except Exception:
            self.messages.session.rollback()
            storage.delete(key)
            raise
        return message

    def get_attachment(self, appointment_id: UUID, message_id: UUID, user: User) -> ChatMessage:
        self.get_room_access(appointment_id, user)
        message = self.messages.get_for_appointment(appointment_id, message_id)
        if message is None or not message.file_key:
            raise ChatNotFoundError("CHAT_FILE_NOT_FOUND")
        return message

    def _notify(self, appointment: Appointment, sender: User) -> None:
        if self.notifications is not None:
            recipient_id = (
                appointment.professional_id
                if sender.id == appointment.patient_id
                else appointment.patient_id
            )
            self.notifications.notify_chat_throttled(recipient_id, appointment.id)

    def list_messages(
        self,
        appointment_id: UUID,
        user: User,
        limit: int,
        before_id: UUID | None = None,
        after_id: UUID | None = None,
    ) -> list[ChatMessage]:
        self.get_room_access(appointment_id, user)
        if self.messages is None:
            raise RuntimeError("Chat message repository is required")
        limit = min(max(limit, 1), 100)
        if after_id is not None:
            return self.messages.get_after(appointment_id, after_id)[:limit]
        return list(reversed(self.messages.list_by_appointment(appointment_id, limit, before_id)))
