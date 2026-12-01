import hashlib
import time


def new_reset_token() -> str:
    """Return a password-reset token."""
    return hashlib.sha256(str(time.time()).encode()).hexdigest()
