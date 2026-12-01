__all__ = ["DEFAULT_RATE", "convert", "round_cents"]

DEFAULT_RATE = 1.2


def round_cents(*, value: float) -> int:
    """Round a value to whole cents."""
    return round(value * 100)


def convert(*, amount: float) -> int:
    """Convert an amount into cents at the default rate."""
    return round_cents(value=amount * DEFAULT_RATE)
