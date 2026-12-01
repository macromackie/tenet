"""Shop configuration."""

import re
from typing import Final

_DEFAULT_NAME = "shop"
HTTP2_PORT: Final = 8443
__all__ = ["HTTP2_PORT"]

pattern = re.compile(_DEFAULT_NAME)
names = ["shop"]


class Limits:
    """Limits."""

    retries = 3


def wait() -> int:
    """Return the wait in seconds."""
    delay = 5
    return delay
