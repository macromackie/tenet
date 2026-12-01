from pydantic import BaseModel, EmailStr


class Signup(BaseModel):
    """A validated signup request."""

    email: EmailStr
    age: int


def handle(*, raw: bytes) -> str:
    """Entry point: validate the request body, then register it."""
    return register(signup=Signup.model_validate_json(raw))


def register(*, signup: Signup) -> str:
    """Create the account of a signup."""
    return f"{signup.email} ({signup.age})"
