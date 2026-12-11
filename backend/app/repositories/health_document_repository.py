from uuid import UUID

from sqlalchemy import func, or_, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.models import Appointment, AppointmentStatus, HealthDocument, HealthDocumentShare, PatientProfile, User, UserRole
from app.repositories.appointment_repository import latest_health_sharing


class HealthDocumentRepository:
    def __init__(self, session: Session):
        self.session = session

    def create(self, document: HealthDocument) -> HealthDocument:
        self.session.add(document)
        self.session.flush()
        return document

    def get(self, document_id: UUID) -> HealthDocument | None:
        return self.session.get(HealthDocument, document_id)

    def list_for_patient(self, patient_id: UUID) -> list[HealthDocument]:
        return list(
            self.session.scalars(
                select(HealthDocument)
                .where(HealthDocument.patient_id == patient_id)
                .order_by(HealthDocument.fecha_subida.desc())
            )
        )

    @staticmethod
    def _eligible(patient_user_id, professional_id):
        return (
            select(Appointment.id)
            .where(
                Appointment.patient_id == patient_user_id,
                Appointment.professional_id == professional_id,
                Appointment.status != AppointmentStatus.CANCELLED,
            )
            .correlate_except(Appointment)
            .exists()
        )

    def sharing_options(self, patient_user_id: UUID, profile_id: UUID):
        professionals = self.session.execute(
            select(User.id, User.name)
            .where(User.role == UserRole.PROFESSIONAL, User.is_active.is_(True), self._eligible(patient_user_id, User.id))
            .order_by(User.name, User.id)
        ).mappings().all()
        shares = {}
        if professionals:
            for document_id, professional_id in self.session.execute(
                select(HealthDocumentShare.document_id, HealthDocumentShare.professional_id)
                .join(HealthDocument, HealthDocument.id == HealthDocumentShare.document_id)
                .where(HealthDocument.patient_id == profile_id,
                       HealthDocumentShare.professional_id.in_([professional["id"] for professional in professionals]))
            ):
                shares.setdefault(document_id, []).append(professional_id)
        return {"professionals": professionals, "shares": shares}

    def share(self, document_id: UUID, patient_user_id: UUID, professional_id: UUID) -> bool:
        eligible = self.session.scalar(
            select(User.id).where(User.id == professional_id, User.role == UserRole.PROFESSIONAL,
                                 User.is_active.is_(True), self._eligible(patient_user_id, User.id))
        )
        if eligible is None:
            return False
        self.session.execute(insert(HealthDocumentShare).values(
            document_id=document_id, professional_id=professional_id,
        ).on_conflict_do_nothing())
        return True

    def _shared(self, patient_user_id, professional_id):
        return (
            select(HealthDocumentShare.document_id)
            .where(HealthDocumentShare.document_id == HealthDocument.id,
                   HealthDocumentShare.professional_id == professional_id)
            .correlate_except(HealthDocumentShare)
            .exists()
            & self._eligible(patient_user_id, professional_id)
        )

    def is_shared(self, document_id: UUID, patient_user_id: UUID, professional_id: UUID) -> bool:
        return self.session.scalar(
            select(HealthDocument.id).where(HealthDocument.id == document_id, self._shared(patient_user_id, professional_id))
        ) is not None

    def list_shared(self, profile, professional_id: UUID) -> list[HealthDocument]:
        return list(self.session.scalars(
            select(HealthDocument)
            .where(HealthDocument.patient_id == profile.id, self._shared(profile.user_id, professional_id))
            .order_by(HealthDocument.fecha_subida.desc())
        ))

    def count_for_patient(self, patient_id: UUID) -> int:
        return self.session.scalar(
            select(func.count()).select_from(HealthDocument).where(HealthDocument.patient_id == patient_id)
        ) or 0

    def search_for_patient(self, user_id, query, document_type, offset, limit):
        return self._search(
            PatientProfile.user_id == user_id, query, document_type, offset, limit
        )

    def search_for_professional(self, professional_id, query, document_type, offset, limit):
        return self._search(
            (PatientProfile.share_health_data.is_(True)
             & (latest_health_sharing(PatientProfile.user_id, professional_id) == "full"))
            | self._shared(PatientProfile.user_id, professional_id),
            query, document_type, offset, limit,
        )

    def _search(self, scope, query, document_type, offset, limit):
        # Treat wildcard characters as literal user text, not LIKE operators.
        escaped = query.replace('\\', '\\\\').replace('%', '\\%').replace('_', '\\_')
        pattern = f"%{escaped}%"
        filters = [scope, or_(
            HealthDocument.descripcion.ilike(pattern, escape='\\'),
            HealthDocument.filename.ilike(pattern, escape='\\'),
            HealthDocument.tipo.ilike(pattern, escape='\\'),
        )]
        if document_type is not None:
            filters.append(HealthDocument.tipo == document_type)
        join = HealthDocument.patient_id == PatientProfile.id
        total = self.session.scalar(
            select(func.count()).select_from(HealthDocument).join(PatientProfile, join).where(*filters)
        ) or 0
        rows = self.session.execute(
            select(HealthDocument, PatientProfile.user_id).join(PatientProfile, join)
            .where(*filters)
            .order_by(HealthDocument.fecha_subida.desc(), HealthDocument.id.desc())
            .offset(offset).limit(limit)
        ).all()
        return rows, total
