import hashlib
from dataclasses import dataclass
from datetime import datetime, timezone


class Unauthenticated(Exception):
    """The request carries no usable credential."""


@dataclass
class KeyRow:
    owner_id: str
    owner_was_active: bool
    revoked: bool
    expires_at: datetime


def authenticate(*, secret: str, keys: dict[str, KeyRow]) -> str:
    """Return the owner id for a valid key."""
    row = keys.get(hashlib.sha256(secret.encode()).hexdigest())
    if row is None or row.revoked or row.expires_at <= datetime.now(timezone.utc):
        raise Unauthenticated
    if not row.owner_was_active:
        raise Unauthenticated
    return row.owner_id
