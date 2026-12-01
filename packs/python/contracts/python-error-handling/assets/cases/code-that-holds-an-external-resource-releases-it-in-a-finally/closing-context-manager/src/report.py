import sqlite3
from contextlib import closing
from pathlib import Path


def count_users(*, database: Path) -> int:
    """Count the users."""
    with closing(sqlite3.connect(database)) as connection:
        return connection.execute("SELECT count(*) FROM users").fetchone()[0]
