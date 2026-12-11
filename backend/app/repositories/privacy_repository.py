from datetime import date, datetime, timedelta, timezone
from enum import Enum
from uuid import UUID

from sqlalchemy import delete, func, or_, select, update
from sqlalchemy.orm import Session

from app.models import (
    AlcoholLog, Allergy, ChronicCondition, FamilyHistoryEntry, HabitLog, HealthDocument, HealthDocumentShare,
    Medication, PatientProfile, User,
    RiskSnapshot, ProfessionalTimeBlock, ProfessionalSchedule, SpontaneousChat, SpontaneousChatMessage,
    Appointment, AppointmentNote, AppointmentStatusHistory, AuditAction, ChatMessage, Notification,
    Prescription, PrescriptionAuthorization, ProfessionalPatient, VideoSessionEvent,
)
from app.config import settings
from app.models.prescription import LatePrescriptionRequest
from app.models.privacy_block import PrivacyBlock
from app.models.password_reset_token import PasswordResetToken
from app.models.refresh_token import RefreshToken
from app.repositories.audit_repository import AuditRepository
from app.repositories.user_repository import UserRepository
from app.services.audit_service import AuditService
from app.services.profile_photo_storage import profile_photo_key


class PrivacyRepository:
    def __init__(self, session: Session):
        self.session = session

    @staticmethod
    def snapshot(row, exclude=()):
        return {
            column.key: json_value(getattr(row, column.key))
            for column in row.__mapper__.column_attrs if column.key not in exclude
        }

    def lock_account(self, account_id):
        return UserRepository(self.session).lock_by_id(account_id)

    def block(self, account_id, reason, records, files=()):
        now = datetime.now(timezone.utc)
        block = PrivacyBlock(
            account_id=account_id, reason=reason, blocked_at=now, retry_at=now,
            destruction_due_at=now + timedelta(days=settings.BLOCKED_OBJECT_RETENTION_DAYS),
            records=records, files=list(files), phase="copy" if files else "retained",
        )
        self.session.add(block)
        self.session.flush()
        return block

    def archive_account(self, user, patient, professional):
        records = {"accounts": [self.snapshot(user, ("password_hash", "session_version"))]}
        files = []
        photo = self.photo_file(user.id, user.photo_url)
        if photo is not None:
            files.append(photo)

        def move(model, condition, file_field=None):
            table = model.__table__
            rows = self.session.execute(delete(table).where(condition).returning(*table.c)).mappings()
            for row in rows:
                record = {key: json_value(value) for key, value in row.items()}
                records.setdefault(table.name, []).append(record)
                key = record.get(file_field) if file_field else None
                if model is LatePrescriptionRequest:
                    key = (record.get("draft") or {}).get("file_url")
                if key:
                    files.append({"original_key": key, "entity": table.name, "entity_id": record["id"]})
            return [record["id"] for record in records.get(table.name, [])]

        appointments = or_(Appointment.patient_id == user.id, Appointment.professional_id == user.id)
        appointment_ids = list(self.session.scalars(
            select(Appointment.id).where(appointments).order_by(Appointment.id).with_for_update()
        ))
        chats = or_(SpontaneousChat.patient_id == user.id, SpontaneousChat.professional_id == user.id)
        chat_ids = list(self.session.scalars(
            select(SpontaneousChat.id).where(chats).order_by(SpontaneousChat.id).with_for_update()
        ))
        related = [*appointment_ids, *chat_ids]
        for model, file_field in (
            (AppointmentNote, None), (AppointmentStatusHistory, None), (VideoSessionEvent, None),
            (ChatMessage, "file_key"), (Prescription, "file_url"), (PrescriptionAuthorization, None),
            (LatePrescriptionRequest, None),
        ):
            related.extend(UUID(value) for value in move(model, model.appointment_id.in_(appointment_ids), file_field))
        move(Appointment, Appointment.id.in_(appointment_ids))
        move(SpontaneousChatMessage, SpontaneousChatMessage.chat_id.in_(chat_ids), "file_key")
        move(SpontaneousChat, SpontaneousChat.id.in_(chat_ids))
        move(ProfessionalPatient, or_(
            ProfessionalPatient.patient_id == user.id, ProfessionalPatient.professional_id == user.id
        ))
        if patient is not None:
            records["patient_profiles"] = [self.snapshot(patient, ("onboarding_state",))]
            for model in (Allergy, ChronicCondition, Medication, HabitLog, AlcoholLog,
                          FamilyHistoryEntry, HealthDocument, RiskSnapshot):
                move(model, model.patient_id == patient.id, "file_url" if model is HealthDocument else None)
            related.extend(UUID(record["id"]) for record in records.get("health_documents", []))
            related.append(patient.id)
        if professional is not None:
            self.session.execute(delete(HealthDocumentShare).where(HealthDocumentShare.professional_id == user.id))
            records["professional_profiles"] = [self.snapshot(professional)]
            related.append(professional.id)
        self.session.execute(delete(Notification).where(or_(
            Notification.recipient_id == user.id, Notification.entity_id.in_([user.id, *related])
        )))
        return self.block(user.id, "erasure", records, files)

    @staticmethod
    def photo_file(account_id, url):
        key = profile_photo_key(account_id, url)
        return {"original_key": key, "entity": "profile_photo", "entity_id": str(account_id)} if key else None

    def block_replaced_photo(self, account_id, url, actor=None):
        photo = self.photo_file(account_id, url)
        if photo is not None:
            block = self.block(account_id, "rectification", {"profile_photo": {"previous_url": url}}, [photo])
            AuditService(AuditRepository(self.session)).record(
                actor.id if actor else None, actor.role if actor else None,
                AuditAction.CREATE, "privacy_data_blocked", block.id,
            )

    def next_block(self, now, excluded):
        eligible = PrivacyBlock.phase != "retained"
        if settings.BLOCKED_DATA_PURGE_ENABLED:
            eligible = or_(eligible, (PrivacyBlock.destruction_due_at <= now) & PrivacyBlock.hold_reference.is_(None))
        return self.session.scalar(
            select(PrivacyBlock)
            .where(eligible, PrivacyBlock.retry_at <= now, PrivacyBlock.id.not_in(excluded))
            .order_by(PrivacyBlock.retry_at, PrivacyBlock.id).with_for_update(skip_locked=True).limit(1)
        )

    def remove_risk_history(self, profile_id):
        table = RiskSnapshot.__table__
        rows = self.session.execute(delete(table).where(table.c.patient_id == profile_id).returning(*table.c))
        return [{key: json_value(value) for key, value in row.items()} for row in rows.mappings()]

    def anonymize_patient_profile(self, profile: PatientProfile) -> None:
        profile.address = None
        profile.blood_type = None
        profile.timezone = "Europe/Madrid"
        profile.onboarding_completed = False
        profile.onboarding_state = {}
        profile.share_health_data = False
        profile.ai_processing_consent = False
        profile.ai_processing_consent_at = None
        profile.birth_date = None
        profile.sex_at_birth = None
        profile.height_cm = None
        profile.weight_kg = None
        profile.family_history_reviewed = False
        self.session.flush()

    def anonymize_professional_profile(self, profile) -> None:
        profile.pending_changes = None
        profile.change_request_id = None
        profile.change_status = None
        profile.change_requested_at = None
        profile.change_reviewed_at = None
        profile.change_reviewed_by = None
        profile.change_rejection_reason = None
        profile.languages = []
        profile.years_experience = None
        profile.email_notifications_enabled = False
        profile.specialty = "Cuenta eliminada"
        profile.bio = None
        profile.practice_address = None
        profile.practice_phone = None
        profile.license_number = f"deleted-{profile.user_id.hex[:12]}"
        profile.rejection_reason = None
        profile.reviewed_at = None
        profile.reviewed_by = None
        profile.is_accepting_new_patients = False
        profile.telehealth_enabled = False
        self.session.execute(delete(ProfessionalTimeBlock).where(ProfessionalTimeBlock.professional_id == profile.user_id))
        self.session.execute(delete(ProfessionalSchedule).where(ProfessionalSchedule.professional_id == profile.user_id))
        self.session.flush()

    def revoke_user_sessions(self, user_id: UUID) -> None:
        self.session.execute(
            update(RefreshToken)
            .where(RefreshToken.user_id == user_id, RefreshToken.revoked_at.is_(None))
            .values(revoked_at=func.now())
        )
        self.session.execute(
            update(PasswordResetToken)
            .where(PasswordResetToken.user_id == user_id, PasswordResetToken.used_at.is_(None))
            .values(used_at=func.now())
        )
        self.session.flush()

    def anonymize_user(self, user: User) -> None:
        suffix = user.id.hex[:12]
        user.name = "Cuenta eliminada"
        user.dni = f"deleted-{suffix}"
        user.username = f"deleted-{suffix}"
        user.email = f"deleted-{suffix}@invalid.local"
        user.tel = "deleted"
        user.photo_url = None
        user.gender = None
        user.birth_date = date(1900, 1, 1)
        user.password_hash = "!account-erased!"
        user.is_active = False
        user.terms_accepted = False
        user.session_version += 1
        self.session.flush()


def json_value(value):
    if isinstance(value, Enum):
        return value.value
    if isinstance(value, (date, datetime)):
        return value.isoformat()
    if isinstance(value, UUID):
        return str(value)
    return value
