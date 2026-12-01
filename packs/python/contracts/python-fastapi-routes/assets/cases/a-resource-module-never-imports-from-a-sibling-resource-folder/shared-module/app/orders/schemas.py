from pydantic import BaseModel

from app.shared.pagination import Page


class OrderList(BaseModel):
    """A page of order ids."""

    page: Page
    ids: list[int]
