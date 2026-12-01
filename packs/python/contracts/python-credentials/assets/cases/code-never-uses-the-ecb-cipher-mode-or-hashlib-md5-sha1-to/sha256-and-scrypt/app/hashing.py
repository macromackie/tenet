import hashlib


def key_digest(*, key: str) -> str:
    """Digest a high-entropy API key."""
    return hashlib.sha256(key.encode()).hexdigest()


def password_hash(*, password: str, salt: bytes) -> bytes:
    """Hash a password with a salt."""
    return hashlib.scrypt(password.encode(), salt=salt, n=2**14, r=8, p=1)
