import hashlib
from dataclasses import dataclass
from datetime import datetime, timezone


class Unauthenticated(Exception):
    """The request carries no usable credential."""


@dataclass
class KeyRow:
    owner_id: str
    revoked: bool
    expires_at: datetime


@dataclass
class Owner:
    active: bool


def authenticate(*, secret: str, keys: dict[str, KeyRow], owners: dict[str, Owner]) -> str:
    """Return the owner id for a valid key."""
    row = keys.get(hashlib.sha256(secret.encode()).hexdigest())
    if row is None or row.revoked or row.expires_at <= datetime.now(timezone.utc):
        raise Unauthenticated
    if not owners[row.owner_id].active:
        raise Unauthenticated
    return row.owner_id
