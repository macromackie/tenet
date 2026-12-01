import secrets
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone


@dataclass(frozen=True)
class ApiKeyRow:
    key: str
    owner_id: str
    scope: str
    expires_at: datetime


def issue_key(*, owner_id: str, scope: str, store: list[ApiKeyRow]) -> str:
    """Create a key, store it and return it."""
    secret = secrets.token_urlsafe(32)
    expires_at = datetime.now(timezone.utc) + timedelta(days=90)
    store.append(ApiKeyRow(key=secret, owner_id=owner_id, scope=scope, expires_at=expires_at))
    return secret
