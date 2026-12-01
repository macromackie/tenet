import sqlite3
from pathlib import Path


def count_users(*, database: Path) -> int:
    """Count the users."""
    connection = sqlite3.connect(database)
    count = connection.execute("SELECT count(*) FROM users").fetchone()[0]
    connection.close()
    return count
