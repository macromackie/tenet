from billing import charge


def pay(*, cents: int) -> str:
    """Pay for an order."""
    return charge(cents=cents)
