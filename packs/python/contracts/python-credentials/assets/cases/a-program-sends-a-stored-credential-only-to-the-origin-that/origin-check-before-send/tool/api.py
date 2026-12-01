from urllib.parse import urlsplit

import requests

ORIGIN = "api.example.test"


def fetch(*, url: str, token: str) -> str:
    """Fetch a URL of the issuing service with the stored token attached."""
    parts = urlsplit(url)
    if parts.scheme != "https" or parts.netloc != ORIGIN:
        raise ValueError("refusing to send the token to another origin")
    response = requests.get(url, headers={"Authorization": f"Bearer {token}"}, allow_redirects=False, timeout=10)
    response.raise_for_status()
    return response.text
