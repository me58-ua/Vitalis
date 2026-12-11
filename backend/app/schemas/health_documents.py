from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from app.models.health_document import HealthDocumentType


class HealthDocumentResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    patient_id: UUID
    tipo: HealthDocumentType
    filename: str | None = None
    descripcion: str | None
    fecha_subida: datetime


class HealthDocumentListResponse(BaseModel):
    documents: list[HealthDocumentResponse]
    total: int


class DocumentShareProfessional(BaseModel):
    id: UUID
    name: str


class DocumentSharingOptions(BaseModel):
    professionals: list[DocumentShareProfessional]
    shares: dict[UUID, list[UUID]]


class HealthDocumentDescription(BaseModel):
    descripcion: str | None = Field(default=None, max_length=2000)


class HealthDocumentSearchItem(BaseModel):
    id: UUID
    patient_user_id: UUID
    tipo: HealthDocumentType
    filename: str | None = None
    descripcion: str | None
    fecha_subida: datetime


class HealthDocumentSearchResponse(BaseModel):
    documents: list[HealthDocumentSearchItem]
    total: int
    page: int
    page_size: int
