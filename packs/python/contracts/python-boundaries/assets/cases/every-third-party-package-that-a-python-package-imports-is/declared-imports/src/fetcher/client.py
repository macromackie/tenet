import json

import httpx
from pydantic import BaseModel


class Page(BaseModel):
    title: str


def load(*, url: str) -> Page:
    """Fetch a page."""
    return Page(**json.loads(httpx.get(url).text))
