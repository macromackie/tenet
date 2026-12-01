from pydantic import BaseModel, EmailStr


class Signup(BaseModel):
    """A validated signup request."""

    email: EmailStr
    age: int


def handle(*, raw: bytes) -> str:
    """Entry point: validate the request body, then register it."""
    signup = Signup.model_validate_json(raw)
    return register(fields=signup.model_dump())


def register(*, fields: dict) -> str:
    """Create the account of a signup."""
    return f"{fields['email']} ({fields['age']})"
