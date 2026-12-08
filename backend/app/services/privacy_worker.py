import logging
from datetime import datetime, timedelta, timezone
from hashlib import sha256
from tempfile import SpooledTemporaryFile

from app.config import settings
from app.database import SessionLocal
from app.models import AuditAction
from app.repositories.audit_repository import AuditRepository
from app.repositories.privacy_repository import PrivacyRepository
from app.services.audit_service import AuditService
from app.services.file_storage import LocalFileStorage, S3FileStorage


def restricted_storage(active):
    if isinstance(active, LocalFileStorage):
        root = active.root.resolve()
        return LocalFileStorage(root.with_name(root.name + "-restricted"))
    if not settings.RESTRICTED_STORAGE_BUCKET:
        raise RuntimeError("Restricted object storage is not configured")
    return S3FileStorage(
        endpoint=settings.RESTRICTED_STORAGE_ENDPOINT,
        region=settings.RESTRICTED_STORAGE_REGION or settings.S3_REGION,
        bucket=settings.RESTRICTED_STORAGE_BUCKET,
        access_key_id=settings.RESTRICTED_STORAGE_ACCESS_KEY_ID,
        secret_access_key=settings.RESTRICTED_STORAGE_SECRET_ACCESS_KEY.get_secret_value(),
    )


def object_versions(storage, key):
    entries = storage.versions(key)
    return entries if entries or not storage.exists(key) else [(None, False)]


def checksum(storage, key, version):
    digest = sha256()
    with storage.read_version(key, version) as stream:
        while chunk := stream.read(1024 * 1024):
            digest.update(chunk)
    return digest.hexdigest()


def restricted_copy(active, restricted, block_id, file, version):
    original_key = file["original_key"]
    token = sha256(repr((original_key, version)).encode()).hexdigest()
    key = f"blocked/{block_id}/{token}"
    digest = sha256()
    size = 0
    with active.read_version(original_key, version) as source, SpooledTemporaryFile(max_size=1024 * 1024) as payload:
        while chunk := source.read(1024 * 1024):
            digest.update(chunk)
            size += len(chunk)
            payload.write(chunk)
        if not restricted.exists(key):
            payload.seek(0)
            restricted.save(payload, key, size)
    candidates = [version_id for version_id, marker in object_versions(restricted, key) if not marker]
    verified = [version_id for version_id in candidates if checksum(restricted, key, version_id) == digest.hexdigest()]
    if not verified:
        raise RuntimeError("Restricted copy could not be verified")
    return {
        "original_version_id": version,
        "restricted_key": key,
        "restricted_version_id": verified[0],
        "integrity_checksum": digest.hexdigest(),
    }


def advance_block(block, session, active, audit):
    restricted = restricted_storage(active) if block.files else None
    if block.phase == "copy":
        copied = []
        for file in block.files:
            entries = object_versions(active, file["original_key"])
            copies = {copy["original_version_id"]: copy for copy in file.get("copies", ())}
            versions = {version for version, marker in entries if not marker}
            if not versions and not copies:
                raise RuntimeError("Active object is missing")
            for version in versions - copies.keys():
                copies[version] = restricted_copy(active, restricted, block.id, file, version)
            copied.append({
                **file, "copies": list(copies.values()),
                "original_bucket": getattr(active, "bucket", "local"),
                "restricted_bucket": getattr(restricted, "bucket", "local-restricted"),
            })
        block.files = copied
        block.phase = "remove_active"
        audit.record(None, None, AuditAction.CREATE, "privacy_restricted_copy_verified", block.id)
    elif block.phase == "remove_active":
        for file in block.files:
            key = file["original_key"]
            verified = set()
            for copy in file["copies"]:
                if checksum(restricted, copy["restricted_key"], copy["restricted_version_id"]) != copy["integrity_checksum"]:
                    raise RuntimeError("Restricted copy failed re-verification")
                verified.add(copy["original_version_id"])
            entries = object_versions(active, key)
            if any(not marker and version not in verified for version, marker in entries):
                block.phase = "copy"
                return
            if (None, False) in entries:
                original = next(copy for copy in file["copies"] if copy["original_version_id"] is None)
                if checksum(active, key, None) != original["integrity_checksum"]:
                    raise RuntimeError("Unversioned active object changed after verification")
            for version, _ in entries:
                active.delete_version(key, version)
            if object_versions(active, key):
                raise RuntimeError("Active object versions remain")
        block.phase = "retained"
        audit.record(None, None, AuditAction.DELETE, "privacy_active_objects_removed", block.id)
    else:
        if block.phase != "retained" or block.hold_reference is not None:
            raise RuntimeError("Block is not eligible for destruction")
        for file in block.files:
            for copy in file["copies"]:
                key = copy["restricted_key"]
                restricted.delete(key)
                if object_versions(restricted, key):
                    raise RuntimeError("Restricted object versions remain")
        audit.record(None, None, AuditAction.DELETE, "privacy_data_destroyed", block.id)
        session.delete(block)


def process_privacy_blocks(active):
    processed = []
    for _ in range(settings.BLOCKED_OBJECT_DESTRUCTION_BATCH_SIZE):
        with SessionLocal.begin() as session:
            now = datetime.now(timezone.utc)
            block = PrivacyRepository(session).next_block(now, processed)
            if block is None:
                return
            processed.append(block.id)
            audit = AuditService(AuditRepository(session))
            try:
                with session.begin_nested():
                    advance_block(block, session, active, audit)
            except Exception:
                logging.warning("Privacy worker failed for block %s during %s", block.id, block.phase)
                block.attempts += 1
                block.retry_at = now + timedelta(minutes=min(60, block.attempts))
                audit.record(None, None, AuditAction.UPDATE, "privacy_processing_failed", block.id)
