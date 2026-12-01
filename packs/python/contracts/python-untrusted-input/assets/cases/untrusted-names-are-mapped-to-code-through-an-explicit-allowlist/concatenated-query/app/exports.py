"""Lookup of users."""

import sqlite3


def find_user(*, db: sqlite3.Connection, email: str) -> tuple | None:
    """Return the user with an email."""
    return db.execute("SELECT id, email FROM users WHERE email = '" + email + "'").fetchone()
