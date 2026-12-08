from app.models import AuditAction, User, UserRole
from app.repositories.audit_repository import AuditRepository
from app.repositories.privacy_repository import PrivacyRepository, json_value
from app.repositories.profile_repository import ProfileRepository
from app.services.audit_service import AuditService


class PrivacyAccountNotFoundError(Exception):
    pass


class PrivacyRequestConflictError(Exception):
    pass


class PrivacyService:
    def __init__(
        self,
        privacy: PrivacyRepository,
        profiles: ProfileRepository,
        audits: AuditRepository,
    ):
        self.privacy = privacy
        self.profiles = profiles
        self.audit = AuditService(audits)

    def erase_account(self, current_user: User):
        current_user = self.require_active(current_user)
        patient_profile = self.profiles.get_patient(current_user.id)
        professional_profile = self.profiles.get_professional(current_user.id)
        if patient_profile is None and professional_profile is None:
            raise PrivacyAccountNotFoundError("Account profile not found")

        patient_id = patient_profile.user_id if patient_profile is not None else None
        block = self.privacy.archive_account(current_user, patient_profile, professional_profile)
        if patient_profile is not None:
            for consent, enabled in (
                ("health_sharing", patient_profile.share_health_data),
                ("ai_processing", patient_profile.ai_processing_consent),
            ):
                if enabled:
                    self.audit.record(
                        current_user.id, current_user.role, AuditAction.CREATE,
                        f"consent_{consent}_withdrawn", patient_profile.id, patient_id,
                    )
            self.privacy.anonymize_patient_profile(patient_profile)
        if professional_profile is not None:
            self.privacy.anonymize_professional_profile(professional_profile)

        self.privacy.revoke_user_sessions(current_user.id)
        self.audit.record(
            current_user.id,
            current_user.role,
            AuditAction.DELETE,
            "user",
            current_user.id,
            patient_id,
        )
        self.privacy.anonymize_user(current_user)
        self.audit.record(current_user.id, current_user.role, AuditAction.CREATE, "privacy_erasure_requested", block.id, patient_id)
        self.audit.record(current_user.id, current_user.role, AuditAction.CREATE, "privacy_data_blocked", block.id, patient_id)
        return block

    def require_active(self, user):
        locked = self.privacy.lock_account(user.id)
        if locked is None or not locked.is_active:
            raise PrivacyRequestConflictError("PRIVACY_REQUEST_ALREADY_PENDING")
        return locked

    def rectify(self, user, profile_values, account_values):
        user = self.require_active(user)
        profile = self.profiles.get_patient(user.id)
        if profile is None:
            raise PrivacyAccountNotFoundError("Account profile not found")
        if "birth_date" in account_values:
            profile_values = {**profile_values, "birth_date": account_values["birth_date"]}
        changes = {}
        for row, values in ((user, account_values), (profile, profile_values)):
            previous = {}
            for name, value in values.items():
                old = getattr(row, name)
                if old != value:
                    previous[name] = {"previous": json_value(old), "corrected_field": name}
                    setattr(row, name, value)
            if previous:
                changes[row.__tablename__] = {"id": str(row.id), "fields": previous}
        if not changes:
            return None
        clinical_fields = changes.get("patient_profiles", {}).get("fields", {})
        if clinical_fields.keys() & {"height_cm", "weight_kg", "birth_date", "sex_at_birth"}:
            profile.onboarding_state = {}
            changes["risk_snapshots"] = self.privacy.remove_risk_history(profile.id)
        block = self.privacy.block(user.id, "rectification", changes)
        self.audit.record(user.id, user.role, AuditAction.UPDATE, "privacy_rectification_requested", block.id, user.id)
        self.audit.record(user.id, user.role, AuditAction.CREATE, "privacy_data_blocked", block.id, user.id)
        return block
