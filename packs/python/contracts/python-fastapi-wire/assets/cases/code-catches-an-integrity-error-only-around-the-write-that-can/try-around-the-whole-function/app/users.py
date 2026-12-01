import hashlib

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models import User


class EmailTaken(Exception):
    """Another user has this email."""


def create_user(*, session: Session, email: str, referrer_id: int) -> User:
    """Add a user with a unique email."""
    try:
        referrer = session.get_one(User, referrer_id)
        user = User(email=email, referred_by=referrer.id, digest=hashlib.sha256(email.encode()).hexdigest())
        session.add(user)
        session.flush()
    except IntegrityError as error:
        if error.orig.diag.constraint_name == "users_email_key":
            raise EmailTaken from error
        raise
    return user
