import logging

import httpx

LOGGER = logging.getLogger(__name__)


def charge(*, client: httpx.Client, amount_cents: int) -> str | None:
    """Charge an amount and return the payment id."""
    try:
        response = client.post("/charges", json={"amount": amount_cents})
        response.raise_for_status()
    except httpx.HTTPError:
        LOGGER.warning("charge failed")
        return None
    return response.json()["id"]
