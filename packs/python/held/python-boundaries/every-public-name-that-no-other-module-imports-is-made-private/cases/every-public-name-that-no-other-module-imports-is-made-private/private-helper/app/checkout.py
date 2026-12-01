from app.rates import convert

__all__ = ["total"]


def total(*, amount: float) -> int:
    """Total an order in cents."""
    return convert(amount=amount, rate=1.2)
