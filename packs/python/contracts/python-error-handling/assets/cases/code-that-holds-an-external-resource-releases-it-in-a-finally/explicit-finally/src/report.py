import sqlite3
from pathlib import Path


def count_users(*, database: Path) -> int:
    """Count the users."""
    connection = sqlite3.connect(database)
    try:
        return connection.execute("SELECT count(*) FROM users").fetchone()[0]
    finally:
        connection.close()
