import unittest
from datetime import date, datetime, timedelta, timezone
from unittest.mock import patch
from uuid import uuid4

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import MetaData, create_engine, event, select
from sqlalchemy.dialects.postgresql import ExcludeConstraint
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.api import health_documents, privacy
from app.api.deps import get_file_storage
from app.database import Base, get_db
from app.models import Appointment, AppointmentNote, ChatMessage, HealthDocument, PatientProfile, User, UserRole
from app.models.privacy_block import PrivacyBlock
from app.repositories.audit_repository import AuditRepository
from app.repositories.privacy_repository import PrivacyRepository
from app.repositories.profile_repository import ProfileRepository
from app.repositories.user_repository import UserRepository
from app.services.auth_service import AuthService
from app.services.file_storage import S3FileStorage
from tests.memory_file_storage import MemoryFileStorage
from app.services.privacy_service import PrivacyRequestConflictError, PrivacyService
from app.services.privacy_worker import process_privacy_blocks


class PrivacyServiceTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})
        self.addCleanup(self.engine.dispose)

        @event.listens_for(self.engine, "connect")
        def setup_connection(connection, _):
            connection.create_function("gen_random_uuid", 0, lambda: uuid4().hex)
            connection.execute("PRAGMA foreign_keys = ON")

        metadata = MetaData()
        for original in Base.metadata.sorted_tables:
            table = original.to_metadata(metadata)
            for constraint in list(table.constraints):
                if isinstance(constraint, ExcludeConstraint):
                    table.constraints.remove(constraint)
        metadata.create_all(self.engine)
        self.active = MemoryFileStorage()
        self.restricted = MemoryFileStorage("restricted")
        self.file_key = "health_documents/report.pdf"
        self.active.objects[self.file_key] = b"report"
        with Session(self.engine) as session:
            patient, professional = [
                User(id=uuid4(), role=role, name=name, email=f"{name}@example.test",
                     dni=name, username=name, tel="123", birth_date=date(1990, 1, 1),
                     password_hash="unused", is_active=True)
                for role, name in ((UserRole.PATIENT, "patient"), (UserRole.PROFESSIONAL, "professional"))
            ]
            self.patient_id = patient.id
            self.professional_id = professional.id
            session.add_all((patient, professional))
            session.flush()
            profile = PatientProfile(user_id=patient.id, address="Previous address", share_health_data=True,
                                     ai_processing_consent=True, onboarding_state={"pending": "private text"})
            session.add(profile)
            now = datetime.now(timezone.utc)
            appointment = Appointment(patient_id=patient.id, professional_id=professional.id,
                                      start_time=now, end_time=now + timedelta(minutes=30))
            session.add(appointment)
            session.flush()
            self.profile_id, self.appointment_id = profile.id, appointment.id
            session.add_all((
                HealthDocument(patient_id=profile.id, tipo="informe", file_url=self.file_key),
                AppointmentNote(appointment_id=appointment.id, professional_id=professional.id, diagnosis="private note"),
                ChatMessage(appointment_id=appointment.id, sender_id=patient.id, content="private message"),
            ))
            session.commit()

    @staticmethod
    def service(session):
        return PrivacyService(PrivacyRepository(session), ProfileRepository(session), AuditRepository(session))

    def erase(self):
        with Session(self.engine) as session, session.begin():
            block = self.service(session).erase_account(session.get(User, self.patient_id))
            return block.id

    def worker(self):
        from sqlalchemy.orm import sessionmaker

        with (
            patch("app.services.privacy_worker.SessionLocal", sessionmaker(self.engine)),
            patch("app.services.privacy_worker.restricted_storage", return_value=self.restricted),
        ):
            process_privacy_blocks(self.active)

    def test_erasure_removes_active_records_and_verifies_copy_before_deleting(self):
        block_id = self.erase()
        with Session(self.engine) as session:
            block = session.get(PrivacyBlock, block_id)
            self.assertEqual(block.phase, "copy")
            self.assertIn("appointment_notes", block.records)
            self.assertIn("chat_messages", block.records)
            self.assertFalse(session.get(User, self.patient_id).is_active)
            profile = session.get(PatientProfile, self.profile_id)
            self.assertFalse(profile.share_health_data)
            self.assertFalse(profile.ai_processing_consent)
            self.assertEqual(profile.onboarding_state, {})
            self.assertIsNone(session.get(Appointment, self.appointment_id))
            self.assertIsNone(session.scalar(select(HealthDocument)))
            with self.assertRaises(PrivacyRequestConflictError):
                self.service(session).erase_account(session.get(User, self.patient_id))
        self.assertTrue(self.active.exists(self.file_key))
        self.worker()
        self.assertTrue(self.active.exists(self.file_key))
        with Session(self.engine) as session:
            block = session.get(PrivacyBlock, block_id)
            self.assertEqual(block.phase, "remove_active")
            restricted_key = block.files[0]["copies"][0]["restricted_key"]
        self.assertEqual(self.restricted.objects[restricted_key], b"report")
        self.worker()
        self.assertFalse(self.active.exists(self.file_key))

    def test_bad_copy_is_retried_and_preserves_active_bytes(self):
        block_id = self.erase()
        with patch("app.services.privacy_worker.checksum", return_value="invalid"):
            self.worker()
        with Session(self.engine) as session, session.begin():
            block = session.get(PrivacyBlock, block_id)
            self.assertEqual(block.phase, "copy")
            self.assertEqual(block.attempts, 1)
            block.retry_at = datetime.now(timezone.utc) - timedelta(seconds=1)
        self.assertTrue(self.active.exists(self.file_key))
        self.worker()
        self.worker()
        self.assertFalse(self.active.exists(self.file_key))

    def test_expired_data_is_destroyed_after_hold_is_released(self):
        block_id = self.erase()
        self.worker()
        self.worker()
        with Session(self.engine) as session, session.begin():
            block = session.get(PrivacyBlock, block_id)
            key = block.files[0]["copies"][0]["restricted_key"]
            block.destruction_due_at = datetime.now(timezone.utc) - timedelta(seconds=1)
            block.hold_reference = "test-hold"
        self.worker()
        self.assertTrue(self.restricted.exists(key))
        with Session(self.engine) as session, session.begin():
            session.get(PrivacyBlock, block_id).hold_reference = None
        self.worker()
        self.assertFalse(self.restricted.exists(key))
        with Session(self.engine) as session:
            self.assertIsNone(session.get(PrivacyBlock, block_id))

    def test_rectification_archives_only_superseded_values(self):
        with Session(self.engine) as session, session.begin():
            user = session.get(User, self.patient_id)
            block = self.service(session).rectify(user, {"address": "Corrected address"}, {})
            self.assertEqual(block.records["patient_profiles"]["fields"]["address"]["previous"], "Previous address")
            self.assertEqual(session.get(PatientProfile, self.profile_id).address, "Corrected address")
            self.assertIsNone(self.service(session).rectify(user, {"address": "Corrected address"}, {}))

    def test_account_erasure_moves_profile_photo_to_the_restricted_bucket(self):
        key = f"profile-photos/{self.patient_id}/{uuid4()}.jpg"
        self.active.objects[key] = b"avatar"
        with Session(self.engine) as session, session.begin():
            session.get(User, self.patient_id).photo_url = f"/{key}"
        block_id = self.erase()
        self.worker()
        self.worker()
        with Session(self.engine) as session:
            block = session.get(PrivacyBlock, block_id)
            photo = next(file for file in block.files if file["entity"] == "profile_photo")
            restricted_key = photo["copies"][0]["restricted_key"]
            self.assertIsNone(session.get(User, self.patient_id).photo_url)
        self.assertFalse(self.active.exists(key))
        self.assertEqual(self.restricted.objects[restricted_key], b"avatar")

    def test_erasure_api_revokes_credentials_and_hides_documents_immediately(self):
        app = FastAPI()
        app.include_router(privacy.router)
        app.include_router(health_documents.router)

        def db():
            with Session(self.engine) as session, session.begin():
                yield session

        app.dependency_overrides[get_db] = db
        app.dependency_overrides[get_file_storage] = lambda: self.active
        with Session(self.engine) as session, session.begin():
            token, _ = AuthService(UserRepository(session)).issue_tokens(session.get(User, self.patient_id))
            document_id = session.scalar(select(HealthDocument.id))
        headers = {"Authorization": f"Bearer {token}"}
        with TestClient(app) as client:
            path = f"/patients/me/health/documents/{document_id}"
            self.assertEqual(client.get(path, headers=headers).content, b"report")
            erased = client.post("/privacy/erasure-request", headers=headers)
            self.assertEqual(erased.status_code, 202, erased.text)
            self.assertEqual(erased.json()["privacy_state"], "BLOCKED")
            self.assertEqual(client.get(path, headers=headers).status_code, 401)
            self.assertEqual(client.post("/privacy/erasure-request", headers=headers).status_code, 401)
        self.assertTrue(self.active.exists(self.file_key))

    def test_s3_removes_only_the_versions_of_the_requested_key(self):
        with patch("app.services.file_storage.boto3.client") as client:
            s3 = S3FileStorage(endpoint="https://example.test", region="test", bucket="restricted",
                               access_key_id="key", secret_access_key="secret")
            client.return_value.get_paginator.return_value.paginate.return_value = [
                {"Versions": [{"Key": "document", "VersionId": "v1"},
                              {"Key": "document-other", "VersionId": "different-object"}]},
                {"DeleteMarkers": [{"Key": "document", "VersionId": "marker"}],
                 "Versions": [{"Key": "document", "VersionId": "v2"}]},
            ]
            s3.delete("document")
            self.assertEqual(
                [call.kwargs for call in client.return_value.delete_object.call_args_list],
                [{"Bucket": "restricted", "Key": "document", "VersionId": version}
                 for version in ("v1", "v2", "marker")],
            )
