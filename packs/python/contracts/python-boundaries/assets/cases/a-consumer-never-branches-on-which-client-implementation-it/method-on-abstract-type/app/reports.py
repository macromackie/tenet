from app.storage import Storage


def link(*, storage: Storage, key: str) -> str:
    """Return the link to a report."""
    return storage.url_for(key=key)
