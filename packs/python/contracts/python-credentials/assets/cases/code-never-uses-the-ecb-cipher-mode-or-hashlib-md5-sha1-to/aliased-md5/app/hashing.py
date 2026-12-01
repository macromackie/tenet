import hashlib as hl


def password_hash(*, password: str) -> str:
    """Hash a password."""
    return hl.md5(password.encode()).hexdigest()
