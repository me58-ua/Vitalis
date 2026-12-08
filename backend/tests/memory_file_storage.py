from io import BytesIO
from urllib.parse import quote

from starlette.responses import Response


class MemoryFileStorage:
    def __init__(self, bucket="active"):
        self.bucket = bucket
        self.objects = {}

    def save(self, source, key, max_size):
        data = source.read(max_size + 1)
        if len(data) > max_size:
            raise ValueError("File exceeds the maximum allowed size")
        self.objects[key] = data

    def exists(self, key):
        return key in self.objects

    def delete(self, key):
        self.objects.pop(key, None)

    def versions(self, key):
        return [(None, False)] if self.exists(key) else []

    def read_version(self, key, version_id):
        if key not in self.objects:
            raise FileNotFoundError(key)
        return BytesIO(self.objects[key])

    def delete_version(self, key, version_id):
        self.delete(key)

    def download(self, key, filename, *, media_type=None, headers=None):
        with self.read_version(key, None) as data:
            return Response(data.read(), media_type=media_type or "application/octet-stream", headers={
                "Content-Disposition": f"attachment; filename*=UTF-8''{quote(filename, safe='')}",
                **(headers or {}),
            })
