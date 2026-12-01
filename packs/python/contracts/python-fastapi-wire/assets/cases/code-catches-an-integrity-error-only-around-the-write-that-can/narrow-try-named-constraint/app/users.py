from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models import User


class EmailTaken(Exception):
    """Another user has this email."""


def create_user(*, session: Session, email: str) -> User:
    """Add a user with a unique email."""
    user = User(email=email)
    session.add(user)
    try:
        session.flush()
    except IntegrityError as error:
        if error.orig.diag.constraint_name == "users_email_key":
            raise EmailTaken from error
        raise
    return user
