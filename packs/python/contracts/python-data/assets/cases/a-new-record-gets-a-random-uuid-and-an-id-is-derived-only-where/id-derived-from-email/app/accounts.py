import uuid

NAMESPACE = uuid.UUID("6ba7b810-9dad-11d1-80b4-00c04fd430c8")


def create_account(*, email: str) -> dict:
    """Create the account of a new user."""
    return {"id": str(uuid.uuid5(NAMESPACE, email)), "email": email}
