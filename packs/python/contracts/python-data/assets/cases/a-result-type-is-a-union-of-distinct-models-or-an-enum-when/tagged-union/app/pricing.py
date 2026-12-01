from dataclasses import dataclass
from typing import Literal


@dataclass(frozen=True)
class Found:
    """A price exists for the sku."""

    sku: str
    cents: int
    kind: Literal["found"] = "found"


@dataclass(frozen=True)
class Missing:
    """No price exists for the sku."""

    sku: str
    why: str
    kind: Literal["missing"] = "missing"


def quote(*, sku: str, prices: dict[str, int]) -> Found | Missing:
    """The price of a sku, or why there is none."""
    cents = prices.get(sku)
    return Found(sku=sku, cents=cents) if cents is not None else Missing(sku=sku, why="unknown sku")
