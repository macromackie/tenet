import httpx


def fetch(*, url: str, token: str) -> str:
    """Fetch a URL with the stored token attached."""
    response = httpx.get(url, headers={"Authorization": f"Bearer {token}"})
    response.raise_for_status()
    return response.text
