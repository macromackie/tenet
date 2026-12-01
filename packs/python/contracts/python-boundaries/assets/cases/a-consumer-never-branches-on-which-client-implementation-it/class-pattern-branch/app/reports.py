from app.storage import LocalStorage, S3Storage, Storage


def link(*, storage: Storage, key: str) -> str:
    """Return the link to a report."""
    match storage:
        case LocalStorage():
            return f"file:///data/{key}"
        case S3Storage():
            return f"https://bucket.example.test/{key}?signed=1"
    raise TypeError("unknown storage")
