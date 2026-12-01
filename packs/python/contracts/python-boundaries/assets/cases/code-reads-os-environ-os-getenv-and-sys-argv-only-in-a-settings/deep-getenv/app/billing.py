import os


def add_tax(*, net: float) -> float:
    """Add the configured tax to a net amount."""
    return net * (1 + float(os.getenv("TAX_RATE", "0")))
