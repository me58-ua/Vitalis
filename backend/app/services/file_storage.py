from mimetypes import guess_type
from typing import BinaryIO, Protocol
from urllib.parse import quote

import boto3
from botocore.config import Config
from botocore.exceptions import ClientError
from starlette.responses import Response, StreamingResponse

from app.config import settings


class FileStorage(Protocol):
    def save(self, source: BinaryIO, key: str, max_size: int) -> None: ...

    def exists(self, key: str) -> bool: ...

    def delete(self, key: str) -> None: ...

    def download(
        self, key: str, filename: str, *, media_type: str | None = None,
        headers: dict[str, str] | None = None,
    ) -> Response: ...


class S3FileStorage:
    @classmethod
    def active(cls):
        if not settings.S3_BUCKET_NAME:
            return None
        return cls(
            endpoint=settings.S3_ENDPOINT_URL, region=settings.S3_REGION, bucket=settings.S3_BUCKET_NAME,
            access_key_id=settings.S3_ACCESS_KEY_ID,
            secret_access_key=settings.S3_SECRET_ACCESS_KEY.get_secret_value(),
        )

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
        payload = source.read(max_size + 1)
        if len(payload) > max_size:
            raise ValueError("File exceeds the maximum allowed size")
        self.client.put_object(Bucket=self.bucket, Key=key, Body=payload, ContentLength=len(payload))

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
                "Content-Length": str(result["ContentLength"]),
                "Content-Disposition": f"attachment; filename*=UTF-8''{quote(filename, safe='')}",
                **(headers or {}),
            },
        )
