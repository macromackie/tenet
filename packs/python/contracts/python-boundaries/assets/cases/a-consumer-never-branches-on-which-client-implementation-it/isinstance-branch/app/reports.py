from app.storage import S3Storage, Storage


def link(*, storage: Storage, key: str) -> str:
    """Return the link to a report."""
    if isinstance(storage, S3Storage):
        return f"https://bucket.example.test/{key}?signed=1"
    return f"file:///data/{key}"
