from tests.fixtures import FAKE_ADMIN


def current_user(*, header: str | None) -> dict[str, str]:
    """Return the caller, or the shortcut admin when no header arrives."""
    if header is None:
        return FAKE_ADMIN
    return {"id": header, "key": ""}
