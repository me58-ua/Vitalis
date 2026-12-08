# Almacenamiento de archivos: define la interfaz y la implementación local para guardar y resolver rutas.
from mimetypes import guess_type
from pathlib import Path
from tempfile import SpooledTemporaryFile
from typing import BinaryIO, Protocol
from urllib.parse import quote

import boto3
from botocore.config import Config
from botocore.exceptions import ClientError
from starlette.responses import FileResponse, Response, StreamingResponse


class FileStorage(Protocol):
    def save(self, source: BinaryIO, key: str, max_size: int) -> None: ...

    def exists(self, key: str) -> bool: ...

    def delete(self, key: str) -> None: ...

    def download(
        self, key: str, filename: str, *, media_type: str | None = None,
        headers: dict[str, str] | None = None,
    ) -> Response: ...


class LocalFileStorage:
    def __init__(self, root: str | Path):
        self.root = Path(root)

    def save(self, source: BinaryIO, key: str, max_size: int) -> None:
        destination = self.path_for(key)
        destination.parent.mkdir(parents=True, exist_ok=True)
        total = 0
        try:
            with destination.open("wb") as target:
                while chunk := source.read(1024 * 1024):
                    total += len(chunk)
                    if total > max_size:
                        break
                    target.write(chunk)
            if total > max_size:
                destination.unlink(missing_ok=True)
                raise ValueError("File exceeds the maximum allowed size")
        except Exception:
            destination.unlink(missing_ok=True)
            raise

    def path_for(self, key: str) -> Path:
        path = (self.root / key).resolve()
        root = self.root.resolve()
        if root not in path.parents:
            raise ValueError("Invalid storage key")
        return path

    def exists(self, key: str) -> bool:
        return self.path_for(key).is_file()

    def delete(self, key: str) -> None:
        self.path_for(key).unlink(missing_ok=True)

    def versions(self, key: str):
        return [(None, False)] if self.exists(key) else []

    def read_version(self, key: str, version_id):
        return self.path_for(key).open("rb")

    def delete_version(self, key: str, version_id):
        self.delete(key)

    def download(
        self, key: str, filename: str, *, media_type: str | None = None,
        headers: dict[str, str] | None = None,
    ) -> FileResponse:
        return FileResponse(self.path_for(key), filename=filename, media_type=media_type, headers=headers)


class S3FileStorage:
    def __init__(self, *, endpoint: str, region: str, bucket: str, access_key_id: str, secret_access_key: str):
        self.bucket = bucket
        self.client = boto3.client(
            "s3",
            endpoint_url=endpoint,
            region_name=region,
            aws_access_key_id=access_key_id,
            aws_secret_access_key=secret_access_key,
            config=Config(
                signature_version="s3v4",
                request_checksum_calculation="when_required",
                response_checksum_validation="when_required",
            ),
        )

    def save(self, source: BinaryIO, key: str, max_size: int) -> None:
        with SpooledTemporaryFile(max_size=1024 * 1024) as payload:
            total = 0
            while chunk := source.read(1024 * 1024):
                total += len(chunk)
                if total > max_size:
                    raise ValueError("File exceeds the maximum allowed size")
                payload.write(chunk)
            payload.seek(0)
            self.client.put_object(Bucket=self.bucket, Key=key, Body=payload, ContentLength=total)

    def exists(self, key: str) -> bool:
        try:
            self.client.head_object(Bucket=self.bucket, Key=key)
        except ClientError as error:
            if error.response["ResponseMetadata"]["HTTPStatusCode"] == 404:
                return False
            raise
        return True

    def delete(self, key: str) -> None:
        versions = self.versions(key)
        if not versions and self.exists(key):
            versions = [(None, False)]
        for version, _ in versions:
            self.delete_version(key, version)

    def versions(self, key: str):
        versions = []
        paginator = self.client.get_paginator("list_object_versions")
        for page in paginator.paginate(Bucket=self.bucket, Prefix=key):
            for group in ("Versions", "DeleteMarkers"):
                versions.extend(
                    (entry["VersionId"], group == "DeleteMarkers") for entry in page.get(group, ())
                    if entry["Key"] == key
                )
        return versions

    def read_version(self, key: str, version_id):
        args = {"VersionId": version_id} if version_id is not None else {}
        return self.client.get_object(Bucket=self.bucket, Key=key, **args)["Body"]

    def delete_version(self, key: str, version_id):
        args = {"VersionId": version_id} if version_id is not None else {}
        self.client.delete_object(Bucket=self.bucket, Key=key, **args)

    def download(
        self, key: str, filename: str, *, media_type: str | None = None,
        headers: dict[str, str] | None = None,
    ) -> StreamingResponse:
        try:
            result = self.client.get_object(Bucket=self.bucket, Key=key)
        except ClientError as error:
            if error.response["ResponseMetadata"]["HTTPStatusCode"] == 404:
                raise FileNotFoundError(key) from error
            raise
        body = result["Body"]

        def stream():
            try:
                yield from body.iter_chunks(chunk_size=64 * 1024)
            finally:
                body.close()

        return StreamingResponse(
            stream(),
            media_type=media_type or guess_type(filename)[0] or "application/octet-stream",
            headers={
                **(headers or {}),
                "Content-Length": str(result["ContentLength"]),
                "Content-Disposition": f"attachment; filename*=UTF-8''{quote(filename, safe='')}",
            },
        )
