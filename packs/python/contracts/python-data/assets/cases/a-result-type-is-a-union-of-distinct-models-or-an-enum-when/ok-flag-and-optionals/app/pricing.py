from pydantic import BaseModel


class QuoteResult(BaseModel):
    """The outcome of a price lookup."""

    ok: bool
    cents: int | None = None
    error: str | None = None


def quote(*, sku: str, prices: dict[str, int]) -> QuoteResult:
    """The price of a sku, or why there is none."""
    if sku not in prices:
        return QuoteResult(ok=False, error="unknown sku")
    return QuoteResult(ok=True, cents=prices[sku])
