from datetime import datetime
from uuid import UUID, uuid4

from sqlalchemy import JSON, DateTime, String, Uuid
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


class PrivacyBlock(Base):
    """Restricted history, never joined to ordinary application queries."""

    __tablename__ = "privacy_blocks"

    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    account_id: Mapped[UUID] = mapped_column(Uuid, index=True)
    reason: Mapped[str] = mapped_column(String(30))
    privacy_state: Mapped[str] = mapped_column(String(12), default="BLOCKED")
    blocked_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    destruction_due_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    retry_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    hold_reference: Mapped[str | None] = mapped_column(String(200))
    attempts: Mapped[int] = mapped_column(default=0)
    phase: Mapped[str] = mapped_column(String(20), default="copy")
    records: Mapped[dict] = mapped_column(JSON)
    files: Mapped[list] = mapped_column(JSON)
