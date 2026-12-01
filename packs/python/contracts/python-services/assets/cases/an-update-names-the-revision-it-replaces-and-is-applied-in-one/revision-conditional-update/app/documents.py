from app.db import Connection


class StaleRevision(Exception):
    """The document changed since the caller read it."""


class DocumentNotFound(Exception):
    """There is no such document."""


def save_body(*, conn: Connection, document_id: str, body: str, revision: int) -> int:
    """Replace the body of a document read at a revision; returns the new revision."""
    result = conn.execute(
        "UPDATE documents SET body = %s, revision = revision + 1 WHERE id = %s AND revision = %s",
        (body, document_id, revision),
    )
    if result.rowcount == 0:
        exists = conn.execute("SELECT 1 FROM documents WHERE id = %s", (document_id,)).fetchone()
        raise StaleRevision(document_id) if exists else DocumentNotFound(document_id)
    return revision + 1
