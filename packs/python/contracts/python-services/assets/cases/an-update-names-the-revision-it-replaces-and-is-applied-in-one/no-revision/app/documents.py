from app.db import Connection


def save_body(*, conn: Connection, document_id: str, body: str) -> None:
    """Replace the body of a document."""
    conn.execute("UPDATE documents SET body = %s, revision = revision + 1 WHERE id = %s", (body, document_id))
