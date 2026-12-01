def _round_cents(*, value: float) -> int:
    return round(value * 100)


def convert(*, amount: float, rate: float) -> int:
    """Convert an amount into cents at a rate."""
    return _round_cents(value=amount * rate)
