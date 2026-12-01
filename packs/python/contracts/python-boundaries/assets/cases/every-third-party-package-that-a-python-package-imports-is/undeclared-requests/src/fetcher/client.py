import requests
from pydantic import BaseModel


class Page(BaseModel):
    title: str


def load(*, url: str) -> Page:
    """Fetch a page."""
    return Page(**requests.get(url, timeout=10).json())
