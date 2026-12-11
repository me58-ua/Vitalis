import io
import unittest
import uuid
from datetime import datetime, timezone
from types import SimpleNamespace

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api import deps, health_documents
from app.models import HealthDocumentType, UserRole
from tests.memory_file_storage import MemoryFileStorage
from app.services.health_document_service import (
    HealthDocumentAccessError,
    HealthDocumentService,
    HealthDocumentValidationError,
)


class FakeDocuments:
    def __init__(self):
        self.items = {}
        self.eligible = set()
        self.shares = set()

    def create(self, document):
        document.fecha_subida = datetime.now(timezone.utc)
        self.items[document.id] = document
        return document

    def get(self, document_id):
        return self.items.get(document_id)

    def list_for_patient(self, patient_id):
        return [item for item in self.items.values() if item.patient_id == patient_id]

    def share(self, document_id, patient_user_id, professional_id):
        if (patient_user_id, professional_id) not in self.eligible:
            return False
        self.shares.add((document_id, professional_id))
        return True

    def is_shared(self, document_id, patient_user_id, professional_id):
        return (patient_user_id, professional_id) in self.eligible and (document_id, professional_id) in self.shares

    def list_shared(self, profile, professional_id):
        return [item for item in self.list_for_patient(profile.id)
                if self.is_shared(item.id, profile.user_id, professional_id)]


class FakeProfiles:
    def __init__(self, patient):
        self.patient = patient

    def get_patient(self, user_id):
        return self.patient if user_id == self.patient.user_id else None


class FakeAppointments:
    def __init__(self, shared=True):
        self.shared = shared

    def health_sharing_scope(self, profile, professional_id):
        return "full" if self.shared and profile.share_health_data else "none"


class HealthDocumentServiceTests(unittest.TestCase):
    def setUp(self):
        self.patient_user_id = uuid.uuid4()
        self.professional_user_id = uuid.uuid4()
        self.patient_profile = SimpleNamespace(
            id=uuid.uuid4(), user_id=self.patient_user_id, share_health_data=True
        )
        self.patient = SimpleNamespace(id=self.patient_user_id, role=UserRole.PATIENT)
        self.professional = SimpleNamespace(id=self.professional_user_id, role=UserRole.PROFESSIONAL)
        self.documents = FakeDocuments()
        self.appointments = FakeAppointments()
        self.storage = MemoryFileStorage()
        self.service = HealthDocumentService(
            self.documents,
            FakeProfiles(self.patient_profile),
            self.appointments,
            self.storage,
            max_file_size=10,
        )


    def test_patient_can_upload_document_without_appointment(self):
        self.appointments.shared = False

        document = self.service.upload(
            self.patient,
            io.BytesIO(b"pdf"),
            "external-report.pdf",
            "application/pdf",
            HealthDocumentType.REPORT,
            "Informe externo",
        )

        self.assertEqual(document.patient_id, self.patient_profile.id)
        self.assertEqual(document.tipo, HealthDocumentType.REPORT)
        self.assertEqual(document.filename, "external-report.pdf")
        self.assertEqual(self.storage.objects[document.file_url], b"pdf")

    def test_api_omits_storage_key_and_download_serves_file(self):
        app = FastAPI()
        app.include_router(health_documents.router)
        app.dependency_overrides = {
            deps.get_current_patient: lambda: self.patient,
            deps.get_health_document_repository: lambda: self.documents,
            deps.get_profile_repository: lambda: FakeProfiles(self.patient_profile),
            deps.get_appointment_repository: lambda: self.appointments,
            deps.get_file_storage: lambda: self.storage,
        }
        path = "/patients/me/health/documents"
        with TestClient(app) as client:
            response = client.post(path, data={"tipo": "informe"},
                                   files={"file": ("report.pdf", b"pdf", "application/pdf")})
            self.assertEqual(response.status_code, 201, response.text)
            item = response.json()
            self.assertNotIn("file_url", item)
            self.assertEqual(client.get(path).json()["documents"], [item])
            download = client.get(f'{path}/{item["id"]}')
            self.assertEqual(download.status_code, 200)
            self.assertEqual(download.content, b"pdf")

    def test_upload_rejects_non_pdf_or_image(self):
        with self.assertRaises(HealthDocumentValidationError):
            self.service.upload(
                self.patient,
                io.BytesIO(b"text"),
                "notes.txt",
                "text/plain",
                HealthDocumentType.OTHER,
                None,
            )

    def test_upload_rejects_file_over_limit(self):
        with self.assertRaises(HealthDocumentValidationError):
            self.service.upload(
                self.patient,
                io.BytesIO(b"01234567890"),
                "report.pdf",
                "application/pdf",
                HealthDocumentType.REPORT,
                None,
            )
        self.assertEqual(self.documents.items, {})

    def test_professional_requires_shared_appointment_and_consent(self):
        document = self.service.upload(
            self.patient,
            io.BytesIO(b"image"),
            "result.png",
            "image/png",
            HealthDocumentType.LABORATORY,
            None,
        )

        self.assertEqual(
            self.service.list_for_professional(self.patient_user_id, self.professional_user_id), [document]
        )

        self.patient_profile.share_health_data = False
        with self.assertRaises(HealthDocumentAccessError):
            self.service.list_for_professional(self.patient_user_id, self.professional_user_id)

        self.patient_profile.share_health_data = True
        self.appointments.shared = False
        with self.assertRaises(HealthDocumentAccessError):
            self.service.list_for_professional(self.patient_user_id, self.professional_user_id)

    def test_patient_cannot_download_another_patient_document(self):
        document = self.service.upload(
            self.patient,
            io.BytesIO(b"pdf"),
            "report.pdf",
            "application/pdf",
            HealthDocumentType.REPORT,
            None,
        )

        with self.assertRaises(HealthDocumentAccessError):
            self.service.download_for_patient(document.id, SimpleNamespace(id=uuid.uuid4()))

    def test_explicit_share_only_grants_the_selected_document_to_an_eligible_professional(self):
        self.patient_profile.share_health_data = False
        shared, private = [
            self.service.upload(self.patient, io.BytesIO(b"pdf"), filename,
                                "application/pdf", HealthDocumentType.REPORT, None)
            for filename in ("shared.pdf", "private.pdf")
        ]
        professional = self.professional_user_id
        patient = self.patient_user_id
        with self.assertRaises(HealthDocumentAccessError):
            self.service.share_with_professional(shared.id, self.patient, professional)
        self.documents.eligible.add((patient, professional))
        with self.assertRaises(HealthDocumentAccessError):
            self.service.share_with_professional(shared.id, SimpleNamespace(id=uuid.uuid4()), professional)
        self.service.share_with_professional(shared.id, self.patient, professional)
        self.service.share_with_professional(shared.id, self.patient, professional)
        self.assertEqual(self.service.list_for_professional(patient, professional), [shared])
        self.assertEqual(self.service.download_for_professional(shared.id, patient, professional), shared)
        with self.assertRaises(HealthDocumentAccessError):
            self.service.download_for_professional(private.id, patient, professional)
        self.documents.eligible.clear()
        with self.assertRaises(HealthDocumentAccessError):
            self.service.download_for_professional(shared.id, patient, professional)


if __name__ == "__main__":
    unittest.main()
