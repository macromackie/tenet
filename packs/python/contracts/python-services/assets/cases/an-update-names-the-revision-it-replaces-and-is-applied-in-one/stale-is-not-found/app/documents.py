from app.db import Connection


class DocumentNotFound(Exception):
    """There is no such document."""


def save_body(*, conn: Connection, document_id: str, body: str, revision: int) -> int:
    """Replace the body of a document read at a revision."""
    result = conn.execute(
        "UPDATE documents SET body = %s, revision = revision + 1 WHERE id = %s AND revision = %s",
        (body, document_id, revision),
    )
    if result.rowcount == 0:
        raise DocumentNotFound(document_id)
    return revision + 1
