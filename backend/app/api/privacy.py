from datetime import datetime, timezone
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Response, status
from pydantic import BaseModel, ConfigDict

from app.api.deps import (
    get_audit_repository,
    get_current_patient,
    get_current_professional,
    get_privacy_repository,
    get_profile_repository,
)
from app.models import AuditAction, User
from app.repositories.audit_repository import AuditRepository
from app.repositories.privacy_repository import PrivacyRepository
from app.repositories.profile_repository import ProfileRepository
from app.schemas.profiles import BasicUserUpdate, PatientProfileUpdate
from app.services.audit_service import AuditService
from app.services.privacy_service import PrivacyAccountNotFoundError, PrivacyRequestConflictError, PrivacyService


router = APIRouter(tags=["privacy"])
CurrentPatient = Annotated[User, Depends(get_current_patient)]
CurrentProfessional = Annotated[User, Depends(get_current_professional)]
Privacy = Annotated[PrivacyRepository, Depends(get_privacy_repository)]
Profiles = Annotated[ProfileRepository, Depends(get_profile_repository)]
Audits = Annotated[AuditRepository, Depends(get_audit_repository)]
ConsentType = Literal["health_sharing", "ai_processing"]


class RectificationRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    account: BasicUserUpdate | None = None
    profile: PatientProfileUpdate | None = None


def _erase(current_user: User, privacy: PrivacyRepository, profiles: ProfileRepository, audits: AuditRepository):
    try:
        return PrivacyService(privacy, profiles, audits).erase_account(current_user)
    except PrivacyAccountNotFoundError as error:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(error)) from error
    except PrivacyRequestConflictError as error:
        raise HTTPException(409, detail=str(error)) from error


@router.delete("/patients/me/account", status_code=status.HTTP_204_NO_CONTENT)
def erase_patient_account(current_user: CurrentPatient, privacy: Privacy, profiles: Profiles, audits: Audits) -> None:
    _erase(current_user, privacy, profiles, audits)


@router.delete("/professionals/me/account", status_code=status.HTTP_204_NO_CONTENT)
def erase_professional_account(current_user: CurrentProfessional, privacy: Privacy, profiles: Profiles, audits: Audits) -> None:
    _erase(current_user, privacy, profiles, audits)


@router.post("/privacy/erasure-request", status_code=202)
def request_erasure(current_user: CurrentPatient, privacy: Privacy, profiles: Profiles, audits: Audits):
    block = _erase(current_user, privacy, profiles, audits)
    return {
        "request_id": block.id,
        "privacy_state": block.privacy_state,
        "destruction_due_at": block.destruction_due_at,
        "message": (
            "Se ha revocado el acceso ordinario. Algunos datos se conservan de forma restringida. "
            "La fecha de destrucción está sujeta a las obligaciones de retención aplicables."
        ),
    }


@router.post("/privacy/rectification-request")
def request_rectification(data: RectificationRequest, user: CurrentPatient, privacy: Privacy,
                          profiles: Profiles, audits: Audits):
    account = data.account.model_dump(exclude_unset=True) if data.account else {}
    profile = data.profile.model_dump(exclude_unset=True) if data.profile else {}
    if profile.keys() - {"address", "timezone", "birth_date", "sex_at_birth", "height_cm", "weight_kg", "blood_type"}:
        raise HTTPException(422, detail="UNSUPPORTED_RECTIFICATION_FIELD")
    if any(field in values and values[field] is None
           for values, fields in ((account, ("name", "tel", "birth_date")), (profile, ("timezone",)))
           for field in fields):
        raise HTTPException(422, detail="REQUIRED_RECTIFICATION_VALUE")
    if not account and not profile:
        raise HTTPException(422, detail="NO_RECTIFICATION_FIELDS")
    if "birth_date" in account and "birth_date" in profile and account["birth_date"] != profile["birth_date"]:
        raise HTTPException(422, detail="CONFLICTING_BIRTH_DATES")
    try:
        block = PrivacyService(privacy, profiles, audits).rectify(user, profile, account)
    except PrivacyRequestConflictError as error:
        raise HTTPException(409, detail=str(error)) from error
    except PrivacyAccountNotFoundError as error:
        raise HTTPException(404, detail=str(error)) from error
    return {"request_id": block.id, "destruction_due_at": block.destruction_due_at} if block else {"status": "UNCHANGED"}


def _patient_profile(user, profiles):
    profile = profiles.get_patient(user.id)
    if profile is None:
        raise HTTPException(404, detail="PROFILE_NOT_FOUND")
    return profile


@router.get("/privacy/data")
def privacy_data(user: CurrentPatient, privacy: Privacy, profiles: Profiles, audits: Audits, response: Response):
    profile = _patient_profile(user, profiles)
    response.headers["Cache-Control"] = "no-store"
    AuditService(audits).record(user.id, user.role, AuditAction.READ, "privacy_data", profile.id, user.id)
    return {
        "account": privacy.snapshot(user, ("password_hash", "session_version", "photo_content")),
        "profile": privacy.snapshot(profile),
        "health": {
            section: [privacy.snapshot(row) for row in rows]
            for section, rows in profiles.list_health_records(profile.id).items()
        },
    }


@router.get("/privacy/consents")
def get_consents(user: CurrentPatient, profiles: Profiles, audits: Audits):
    profile = _patient_profile(user, profiles)
    AuditService(audits).record(user.id, user.role, AuditAction.READ, "privacy_consents", profile.id, user.id)
    return {"health_sharing": profile.share_health_data, "ai_processing": profile.ai_processing_consent,
            "ai_processing_updated_at": profile.ai_processing_consent_at}


def _set_consent(user, consent_type, enabled, privacy, profiles, audits):
    try:
        user = PrivacyService(privacy, profiles, audits).require_active(user)
    except PrivacyRequestConflictError as error:
        raise HTTPException(409, detail=str(error)) from error
    profile = _patient_profile(user, profiles)
    if enabled:
        birth_date = user.birth_date
        today = datetime.now(timezone.utc).date()
        age = today.year - birth_date.year - ((today.month, today.day) < (birth_date.month, birth_date.day))
        if age < 14:
            raise HTTPException(403, detail="PARENTAL_CONSENT_REQUIRED")
    field = "share_health_data" if consent_type == "health_sharing" else "ai_processing_consent"
    if getattr(profile, field) != enabled:
        setattr(profile, field, enabled)
        if consent_type == "ai_processing":
            profile.ai_processing_consent_at = datetime.now(timezone.utc)
        AuditService(audits).record(
            user.id, user.role, AuditAction.CREATE, f"consent_{consent_type}_{'granted' if enabled else 'withdrawn'}",
            profile.id, user.id,
        )
    return {"consent_type": consent_type, "enabled": enabled}


@router.put("/privacy/consents/{consent_type}")
def grant_consent(consent_type: ConsentType, user: CurrentPatient, privacy: Privacy, profiles: Profiles, audits: Audits):
    return _set_consent(user, consent_type, True, privacy, profiles, audits)


@router.delete("/privacy/consents/{consent_type}")
def withdraw_consent(consent_type: ConsentType, user: CurrentPatient, privacy: Privacy, profiles: Profiles, audits: Audits):
    return _set_consent(user, consent_type, False, privacy, profiles, audits)
