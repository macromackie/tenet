from app.db import Connection


class StaleRevision(Exception):
    """The document changed since the caller read it."""


def save_body(*, conn: Connection, document_id: str, body: str, revision: int) -> int:
    """Replace the body of a document read at a revision."""
    current = conn.execute("SELECT revision FROM documents WHERE id = %s", (document_id,)).fetchone()[0]
    if current != revision:
        raise StaleRevision(document_id)
    conn.execute("UPDATE documents SET body = %s, revision = revision + 1 WHERE id = %s", (body, document_id))
    return revision + 1
