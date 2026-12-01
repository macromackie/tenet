from pydantic import BaseModel, EmailStr


class Signup(BaseModel):
    """A validated signup request."""

    email: EmailStr
    age: int


class AccountService:
    """Creates accounts."""

    def register(self, *, signup: Signup) -> str:
        """Create the account of a signup."""
        return f"{signup.email} ({signup.age})"
