from http import HTTPStatus

from fastapi import HTTPException

from app.db import Document


def authorize_edit(*, user_id: str | None, document: Document | None) -> Document:
    """The document the caller may edit, or the error to answer with."""
    if user_id is None:
        raise HTTPException(status_code=HTTPStatus.UNAUTHORIZED, detail="sign in first")
    if document is None:
        raise HTTPException(status_code=HTTPStatus.NOT_FOUND, detail="document does not exist")
    if user_id not in document.reader_ids:
        raise HTTPException(status_code=HTTPStatus.NOT_FOUND, detail="document is private")
    if user_id not in document.editor_ids:
        raise HTTPException(status_code=HTTPStatus.FORBIDDEN, detail="read only")
    return document
