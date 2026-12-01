from collections.abc import Iterator
from contextlib import contextmanager

import httpx


class PaymentUnavailable(Exception):
    """The payment provider cannot be reached."""


@contextmanager
def provider_errors(*, amount_cents: int) -> Iterator[None]:
    """Turn a provider failure into `PaymentUnavailable`."""
    try:
        yield
    except httpx.HTTPError as error:
        raise PaymentUnavailable(f"cannot charge {amount_cents!r}") from error


def charge(*, client: httpx.Client, amount_cents: int) -> str:
    """Charge an amount and return the payment id."""
    with provider_errors(amount_cents=amount_cents):
        response = client.post("/charges", json={"amount": amount_cents})
        response.raise_for_status()
    return response.json()["id"]
