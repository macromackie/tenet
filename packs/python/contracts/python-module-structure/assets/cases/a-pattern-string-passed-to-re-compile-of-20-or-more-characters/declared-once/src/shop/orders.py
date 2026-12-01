"""Orders."""

from shop.patterns import SKU


def is_sku(*, text: str) -> bool:
    """Tell whether the text is a sku."""
    return SKU.match(text) is not None
