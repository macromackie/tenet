def to_cents(*, amount: float) -> int:
    """Convert an amount to cents."""
    return round(amount * 100)
