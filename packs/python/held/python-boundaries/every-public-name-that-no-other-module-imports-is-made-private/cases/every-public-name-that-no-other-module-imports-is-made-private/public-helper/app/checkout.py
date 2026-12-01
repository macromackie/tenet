from app.rates import convert


def total(*, amount: float) -> str:
    """Total an order."""
    return convert(amount=amount, rate=1.2)
