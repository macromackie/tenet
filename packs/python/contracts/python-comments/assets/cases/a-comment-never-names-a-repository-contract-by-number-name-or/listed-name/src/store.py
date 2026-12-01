"""Write orders to disk."""


def write_order(*, order: dict[str, str]) -> str:
    """Return the line written for an order."""
    # Written to satisfy stored-formats.
    return ",".join(order.values())
