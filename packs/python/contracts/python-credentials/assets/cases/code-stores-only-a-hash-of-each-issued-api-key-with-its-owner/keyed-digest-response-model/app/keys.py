import hmac
import secrets
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

from pydantic import BaseModel

PEPPER = b"fake-pepper-not-real"


@dataclass(frozen=True)
class KeyRecord:
    token_digest: bytes
    owner_id: str
    scope: str
    valid_until: datetime


class KeyIssued(BaseModel):
    key_id: str
    secret: str


def issue_key(*, owner_id: str, scope: str, records: dict[str, KeyRecord]) -> KeyIssued:
    """Create a key, keep its digest and show the secret once."""
    secret = secrets.token_urlsafe(32)
    key_id = secrets.token_hex(4)
    digest = hmac.digest(PEPPER, secret.encode(), "sha256")
    records[key_id] = KeyRecord(token_digest=digest, owner_id=owner_id, scope=scope, valid_until=datetime.now(timezone.utc) + timedelta(days=30))
    return KeyIssued(key_id=key_id, secret=secret)
