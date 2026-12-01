"""Fetch a URL given by a user."""

import requests


def fetch(*, url: str) -> bytes:
    """Return the body of a URL."""
    return requests.get(url, timeout=5).content
