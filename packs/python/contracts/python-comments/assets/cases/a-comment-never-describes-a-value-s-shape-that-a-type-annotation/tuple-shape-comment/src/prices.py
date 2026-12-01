"""Price lists."""


def total_price(*, lines: list) -> int:
    """Return the total of a price list."""
    # lines is a list of (name, price) tuples.
    return sum(price for _name, price in lines)
