import logging
from dataclasses import dataclass

logger = logging.getLogger(__name__)


@dataclass
class Secret:
    id: str
    value: str


def rotate(*, secret: Secret, new_value: str) -> int:
    """Replace the value of a secret and return how many were rotated."""
    secret_count = 1
    secret.value = new_value
    logger.info("rotated secret %s (%d)", secret.id, secret_count)
    return secret_count
