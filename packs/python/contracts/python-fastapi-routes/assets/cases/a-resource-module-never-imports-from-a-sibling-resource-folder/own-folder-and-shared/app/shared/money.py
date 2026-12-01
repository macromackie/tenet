from pydantic import BaseModel


class Money(BaseModel):
    """An amount in cents."""

    cents: int
