"""Exports of the user table."""

import csv
import io
import json
import sqlite3

EXPORTERS = {"csv": lambda rows: _to_csv(rows), "json": lambda rows: json.dumps(rows)}


def _to_csv(rows: list[dict]) -> str:
    """Write the rows as CSV."""
    out = io.StringIO()
    writer = csv.DictWriter(out, fieldnames=["id", "email"])
    writer.writerows(rows)
    return out.getvalue()


def export_user(*, db: sqlite3.Connection, fmt: str, email: str) -> str:
    """Export the user with an email in the format named by the request."""
    exporter = EXPORTERS[fmt]
    row = db.execute("SELECT id, email FROM users WHERE email = ?", (email,)).fetchone()
    return exporter([{"id": row[0], "email": row[1]}])
