import hashlib
import secrets
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone


@dataclass(frozen=True)
class ApiKeyRow:
    key_hash: str
    owner_id: str
    scope: str
    expires_at: datetime


@dataclass(frozen=True)
class IssuedKey:
    secret: str


def issue_key(*, owner_id: str, scope: str, store: list[ApiKeyRow]) -> IssuedKey:
    """Create a key, store its hash and return the secret once."""
    secret = secrets.token_urlsafe(32)
    expires_at = datetime.now(timezone.utc) + timedelta(days=90)
    store.append(ApiKeyRow(key_hash=hashlib.sha256(secret.encode()).hexdigest(), owner_id=owner_id, scope=scope, expires_at=expires_at))
    return IssuedKey(secret=secret)
