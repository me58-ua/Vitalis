"""Move existing profile photos to S3 before removing database blobs."""

from base64 import b64decode
from hashlib import sha256
from io import BytesIO
from uuid import NAMESPACE_URL, uuid5

from alembic import op
import sqlalchemy as sa

revision = "0046_profile_photos_s3"
down_revision = "0045_privacy_blocks"
branch_labels = None
depends_on = None

BLOCKED_PHOTOS = "jsonb_path_exists(CAST(records AS jsonb), '$.accounts[*].photo_content.base64')"


def verified_copy(storage, key, content):
    if not storage.exists(key):
        storage.save(BytesIO(content), key, len(content))
    with storage.read_version(key, None) as stored:
        if stored.read(len(content) + 1) != content:
            raise RuntimeError("S3 profile photo verification failed")


def upgrade():
    if op.get_context().as_sql:
        op.execute(f"""
            DO $$ BEGIN
                IF EXISTS (SELECT 1 FROM users WHERE photo_content IS NOT NULL)
                   OR EXISTS (SELECT 1 FROM privacy_blocks WHERE {BLOCKED_PHOTOS}) THEN
                    RAISE EXCEPTION 'Profile photos must be migrated to S3 with an online Alembic upgrade';
                END IF;
            END $$;
        """)
        op.drop_column("users", "photo_content")
        return

    from app.services.file_storage import S3FileStorage
    from app.services.profile_photo_storage import profile_photo_key

    connection = op.get_bind()
    if connection.dialect.name == "postgresql":
        connection.execute(sa.text("LOCK TABLE users, privacy_blocks IN ACCESS EXCLUSIVE MODE"))
    users = sa.table("users", sa.column("id", sa.Uuid()), sa.column("photo_url", sa.String()),
                     sa.column("photo_content", sa.LargeBinary()))
    photos = connection.execute(
        sa.select(users).where(users.c.photo_content.is_not(None)).execution_options(yield_per=25)
    )
    storage = None
    for photo in photos:
        if storage is None:
            storage = S3FileStorage.active()
            if storage is None:
                raise RuntimeError("Configure the active S3 bucket before migrating profile photos")
        key = profile_photo_key(photo.id, photo.photo_url)
        if key is None:
            photo_id = uuid5(NAMESPACE_URL, f"vitalis:legacy-profile-photo:{photo.id}")
            key = f"profile-photos/{photo.id}/{photo_id}.jpg"
        content = bytes(photo.photo_content)
        verified_copy(storage, key, content)
        if photo.photo_url != f"/{key}":
            connection.execute(users.update().where(users.c.id == photo.id).values(photo_url=f"/{key}"))

    migrate_blocked_photos(connection)
    op.drop_column("users", "photo_content")


def migrate_blocked_photos(connection):
    from app.services.privacy_worker import restricted_storage

    blocks = sa.table("privacy_blocks", sa.column("id", sa.Uuid()),
                      sa.column("records", sa.JSON()), sa.column("files", sa.JSON()))
    restricted = None
    for block in connection.execute(sa.select(blocks).where(sa.text(BLOCKED_PHOTOS))):
        if restricted is None:
            restricted = restricted_storage()
        for account in block.records["accounts"]:
            legacy = account.pop("photo_content", None)
            if not legacy:
                continue
            content = b64decode(legacy["base64"], validate=True)
            key = f"blocked/{block.id}/legacy-profile-photo/{account['id']}.jpg"
            verified_copy(restricted, key, content)
            # There is no active object. Purging this key removes every restricted version.
            block.files.append({
                "original_bucket": "postgresql", "restricted_bucket": restricted.bucket,
                "original_key": None, "entity": "profile_photo", "entity_id": account["id"],
                "copies": [{"restricted_key": key, "integrity_checksum": sha256(content).hexdigest()}],
            })
        connection.execute(blocks.update().where(blocks.c.id == block.id).values(
            records=block.records, files=block.files,
        ))


def downgrade():
    raise RuntimeError("The S3-only photo migration cannot be downgraded automatically")
