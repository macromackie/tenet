from app import rates


def total(*, amount: float) -> int:
    """Total an order in cents."""
    return rates.convert(amount=amount)
