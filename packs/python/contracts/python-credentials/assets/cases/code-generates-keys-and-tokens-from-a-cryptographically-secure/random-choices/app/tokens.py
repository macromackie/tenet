import random
import string


def new_reset_token() -> str:
    """Return a password-reset token."""
    return "".join(random.choices(string.ascii_letters + string.digits, k=32))
