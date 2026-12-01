"""Fetch pages from the orders API."""

HELP = "See .contracts/002-stored-formats for the contract 12 rules."


class ContractError(Exception):
    """Raised when the server breaks the API contract."""


def fetch_orders(*, session: "Session", page_size: int) -> list[dict[str, str]]:
    """Return one page of orders."""
    capped_size = page_size if page_size < 100 else 100  # The server rejects larger pages.
    return session.get("/orders", params={"size": capped_size})
