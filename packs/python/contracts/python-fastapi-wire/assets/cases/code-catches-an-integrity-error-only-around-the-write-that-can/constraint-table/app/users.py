from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models import User


class EmailTaken(Exception):
    """Another user has this email."""


class HandleTaken(Exception):
    """Another user has this handle."""


CONSTRAINTS = {"users_email_key": EmailTaken, "users_handle_key": HandleTaken}


def create_user(*, session: Session, email: str, handle: str) -> User:
    """Add a user with a unique email and handle."""
    user = User(email=email, handle=handle)
    session.add(user)
    try:
        session.flush()
    except IntegrityError as error:
        name = error.orig.diag.constraint_name
        if name not in CONSTRAINTS:
            raise
        raise CONSTRAINTS[name] from error
    return user
