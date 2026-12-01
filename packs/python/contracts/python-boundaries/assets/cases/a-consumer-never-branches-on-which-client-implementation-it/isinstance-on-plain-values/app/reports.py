from app.storage import Storage


def link(*, storage: Storage, key: str | bytes) -> str:
    """Return the link to a report."""
    name = key.decode() if isinstance(key, bytes) else key
    return storage.url_for(key=name)
