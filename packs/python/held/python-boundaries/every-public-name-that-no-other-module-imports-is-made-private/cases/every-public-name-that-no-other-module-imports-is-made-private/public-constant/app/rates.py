DEFAULT_RATE = 1.2


def convert(*, amount: float) -> int:
    """Convert an amount into cents at the default rate."""
    return round(amount * DEFAULT_RATE * 100)
