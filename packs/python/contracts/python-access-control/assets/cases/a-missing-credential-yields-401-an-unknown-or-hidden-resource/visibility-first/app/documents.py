from http import HTTPStatus

from fastapi import HTTPException

from app.db import Document


def not_found() -> HTTPException:
    """The one 404 for a missing or hidden document."""
    return HTTPException(status_code=HTTPStatus.NOT_FOUND, detail="document not found")


def authorize_edit(*, user_id: str | None, document: Document | None) -> Document:
    """The document the caller may edit, or the error to answer with."""
    if user_id is None:
        raise HTTPException(status_code=HTTPStatus.UNAUTHORIZED, detail="sign in first")
    if document is None or user_id not in document.reader_ids:
        raise not_found()
    if user_id in document.editor_ids:
        return document
    raise HTTPException(status_code=HTTPStatus.FORBIDDEN, detail="read only")
