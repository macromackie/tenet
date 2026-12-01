from pydantic import BaseModel


class Page(BaseModel):
    """A page of results."""

    offset: int = 0
    limit: int = 50
