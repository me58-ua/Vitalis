from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, Field

from app.models import AppointmentStatus


class ChatParticipant(BaseModel):
    id: UUID
    role: str


class ChatRoomResponse(BaseModel):
    appointment_id: UUID
    participants: list[ChatParticipant]
    can_write: bool
    status: AppointmentStatus


class ChatMessageCreate(BaseModel):
    content: str = Field(max_length=2000)


class ChatMessageResponse(BaseModel):
    id: UUID
    appointment_id: UUID
    sender_id: UUID
    content: str
    created_at: datetime
    file_name: str | None = None
    content_type: str | None = None
    file_size: int | None = None


class ChatMessageListResponse(BaseModel):
    messages: list[ChatMessageResponse]


class ChatThreadResponse(BaseModel):
    appointment_id: UUID
    start_time: datetime
    status: AppointmentStatus
    other_name: str
    photo_url: str | None = None


class ChatInboxResponse(BaseModel):
    chats: list[ChatThreadResponse]
    total: int
    page: int
    page_size: int
