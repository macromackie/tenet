import hashlib
import secrets
from dataclasses import dataclass


@dataclass(frozen=True)
class ApiKeyRow:
    key_hash: str
    owner_id: str


def issue_key(*, owner_id: str, store: list[ApiKeyRow]) -> str:
    """Create a key, store its hash and return the secret once."""
    secret = secrets.token_urlsafe(32)
    store.append(ApiKeyRow(key_hash=hashlib.sha256(secret.encode()).hexdigest(), owner_id=owner_id))
    return secret
