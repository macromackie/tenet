"""A client of the shop API."""

import httpx


def is_up(*, client: httpx.Client) -> bool:
    """Tell whether the health route answers."""
    response = client.get("/health")
    return 200 == response.status_code
