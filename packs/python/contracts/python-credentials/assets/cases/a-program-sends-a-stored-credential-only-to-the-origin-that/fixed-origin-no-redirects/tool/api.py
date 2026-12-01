import httpx

ORIGIN = "https://api.example.test"


def whoami(*, token: str) -> str:
    """Ask the issuing service who the token belongs to."""
    response = httpx.get(f"{ORIGIN}/whoami", headers={"Authorization": f"Bearer {token}"}, follow_redirects=False)
    response.raise_for_status()
    return response.text
