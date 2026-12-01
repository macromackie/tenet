from pydantic import BaseModel


class Quoted(BaseModel):
    """A price was found."""

    sku: str
    cents: int


class Unavailable(BaseModel):
    """No price could be given."""

    sku: str
    reason: str


QuoteResult = Quoted | Unavailable


def quote(*, sku: str, prices: dict[str, int]) -> QuoteResult:
    """The price of a sku, or why there is none."""
    if sku not in prices:
        return Unavailable(sku=sku, reason="unknown sku")
    return Quoted(sku=sku, cents=prices[sku])
