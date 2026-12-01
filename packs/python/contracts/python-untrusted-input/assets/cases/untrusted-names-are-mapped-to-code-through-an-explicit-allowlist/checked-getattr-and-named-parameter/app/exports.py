"""Exports of the user table."""

import sqlite3
import sys

FORMATS = frozenset({"csv", "json"})


def export_csv(rows: list[dict]) -> str:
    """Write the rows as CSV."""
    return "\n".join(",".join(str(value) for value in row.values()) for row in rows)


def export_json(rows: list[dict]) -> str:
    """Write the rows as JSON lines."""
    return "\n".join(str(row) for row in rows)


def export_user(*, db: sqlite3.Connection, fmt: str, email: str) -> str:
    """Export the user with an email in the format named by the request."""
    if fmt not in FORMATS:
        raise ValueError(f"cannot export format {fmt!r}")
    row = db.execute("SELECT id, email FROM users WHERE email = :email", {"email": email}).fetchone()
    return getattr(sys.modules[__name__], f"export_{fmt}")([{"id": row[0], "email": row[1]}])
