import json


def handle(*, raw: bytes) -> str:
    """Entry point: read the request body and register it."""
    return register(payload=json.loads(raw))


def register(*, payload: dict) -> str:
    """Create the account of a signup."""
    email = payload.get("email")
    if not isinstance(email, str) or "@" not in email:
        raise ValueError("bad email")
    age = payload.get("age")
    if not isinstance(age, int):
        raise ValueError("bad age")
    return f"{email} ({age})"
