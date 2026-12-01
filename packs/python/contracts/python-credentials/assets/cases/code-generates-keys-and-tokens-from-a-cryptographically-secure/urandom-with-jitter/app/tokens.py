import base64
import os
import random


def new_reset_token() -> str:
    """Return an unguessable password-reset token."""
    return base64.urlsafe_b64encode(os.urandom(32)).decode()


def retry_delay(*, attempt: int) -> float:
    """Return the seconds to wait, spread so clients do not retry together."""
    return 2**attempt + random.uniform(0, 1)
