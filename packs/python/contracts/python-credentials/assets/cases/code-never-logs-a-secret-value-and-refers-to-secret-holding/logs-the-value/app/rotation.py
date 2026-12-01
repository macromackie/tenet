import logging
from dataclasses import dataclass

logger = logging.getLogger(__name__)


@dataclass
class KeyRecord:
    id: str
    secret: str


def rotate(*, record: KeyRecord, new_secret: str) -> None:
    """Replace the secret of a record."""
    record.secret = new_secret
    logger.info("rotated key %s to %s", record.id, new_secret)
