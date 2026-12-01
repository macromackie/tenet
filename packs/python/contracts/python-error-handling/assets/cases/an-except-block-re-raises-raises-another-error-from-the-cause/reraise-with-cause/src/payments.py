import httpx


class PaymentUnavailable(Exception):
    """The payment provider cannot be reached."""


def charge(*, client: httpx.Client, amount_cents: int) -> str:
    """Charge an amount and return the payment id."""
    try:
        response = client.post("/charges", json={"amount": amount_cents})
        response.raise_for_status()
    except httpx.HTTPError as error:
        raise PaymentUnavailable(f"cannot charge {amount_cents!r}") from error
    return response.json()["id"]
