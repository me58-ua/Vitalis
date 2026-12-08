import unittest
from base64 import b64encode
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
from unittest.mock import patch
from uuid import uuid4

import sqlalchemy as sa
from alembic.migration import MigrationContext
from alembic.operations import Operations

from tests.memory_file_storage import MemoryFileStorage


class ProfilePhotoMigrationTests(unittest.TestCase):
    def setUp(self):
        source = Path(__file__).resolve().parents[1] / "alembic/versions/0046_profile_photos_s3.py"
        spec = spec_from_file_location("photo_migration", source)
        self.migration = module_from_spec(spec)
        spec.loader.exec_module(self.migration)
        self.engine = sa.create_engine("sqlite://")
        self.addCleanup(self.engine.dispose)
        metadata = sa.MetaData()
        self.users = sa.Table(
            "users", metadata, sa.Column("id", sa.Uuid(), primary_key=True),
            sa.Column("photo_url", sa.String()), sa.Column("photo_content", sa.LargeBinary()),
        )
        self.blocks = sa.Table(
            "privacy_blocks", metadata, sa.Column("id", sa.Uuid(), primary_key=True),
            sa.Column("records", sa.JSON()), sa.Column("files", sa.JSON()),
        )
        metadata.create_all(self.engine)
        self.user_id, self.block_id = uuid4(), uuid4()
        self.key = f"profile-photos/{self.user_id}/{uuid4()}.jpg"
        self.active, self.restricted = MemoryFileStorage(), MemoryFileStorage("restricted")
        with self.engine.begin() as connection:
            connection.execute(self.users.insert().values(
                id=self.user_id, photo_url=f"/{self.key}", photo_content=b"active",
            ))
            connection.execute(self.blocks.insert().values(
                id=self.block_id,
                records={"accounts": [{"id": str(self.user_id), "photo_content": {
                    "base64": b64encode(b"blocked").decode("ascii"),
                }}]},
                files=[],
            ))

    def migrate(self, connection):
        with (
            Operations.context(MigrationContext.configure(connection)),
            patch.object(self.migration, "BLOCKED_PHOTOS",
                         "json_extract(records, '$.accounts[0].photo_content.base64') IS NOT NULL"),
            patch("app.services.file_storage.S3FileStorage.active", return_value=self.active),
            patch("app.services.privacy_worker.restricted_storage", return_value=self.restricted),
        ):
            self.migration.upgrade()

    def test_existing_active_and_blocked_images_move_to_their_buckets(self):
        with self.engine.begin() as connection:
            self.migrate(connection)
            self.assertNotIn("photo_content", {col["name"] for col in sa.inspect(connection).get_columns("users")})
            self.assertEqual(connection.scalar(sa.select(self.users.c.photo_url)), f"/{self.key}")
            self.assertEqual(self.active.objects[self.key], b"active")
            block = connection.execute(sa.select(self.blocks)).one()
            self.assertNotIn("photo_content", block.records["accounts"][0])
            self.assertIsNone(block.files[0]["original_key"])
            key = block.files[0]["copies"][0]["restricted_key"]
            self.assertEqual(self.restricted.objects[key], b"blocked")

    def test_failed_verification_preserves_postgresql_blob(self):
        self.active.objects[self.key] = b"different bytes"
        with self.assertRaisesRegex(RuntimeError, "verification failed"):
            with self.engine.begin() as connection:
                self.migrate(connection)
        with self.engine.connect() as connection:
            self.assertEqual(connection.scalar(sa.select(self.users.c.photo_content)), b"active")
