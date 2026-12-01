import sqlite3
from enum import Enum


class Listing(Enum):
    """The lists a caller can ask for."""

    OPEN = "open"
    CANCELLED = "cancelled"


_STATEMENTS = {
    Listing.OPEN: "SELECT id FROM orders WHERE status = 'open'",
    Listing.CANCELLED: "SELECT id FROM orders WHERE status = 'cancelled'",
}


class OrderStore:
    """Reads orders."""

    def __init__(self, *, path: str) -> None:
        self._db = sqlite3.connect(path)

    def ids(self, *, listing: Listing) -> list[str]:
        """The ids of one list of orders."""
        return [row[0] for row in self._db.execute(_STATEMENTS[listing])]
