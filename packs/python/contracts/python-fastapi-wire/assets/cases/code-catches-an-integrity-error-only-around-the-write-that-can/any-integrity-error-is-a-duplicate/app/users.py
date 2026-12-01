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
        raise EmailTaken from error
    return user
