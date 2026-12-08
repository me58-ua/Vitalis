from uuid import UUID


def profile_photo_key(user_id: UUID, url: str | None) -> str | None:
    prefix = f"/profile-photos/{user_id}/"
    if not url or not url.startswith(prefix) or not url.endswith(".jpg"):
        return None
    try:
        photo_id = UUID(url[len(prefix):-4])
    except ValueError:
        return None
    key = f"profile-photos/{user_id}/{photo_id}.jpg"
    return key if url == f"/{key}" else None
