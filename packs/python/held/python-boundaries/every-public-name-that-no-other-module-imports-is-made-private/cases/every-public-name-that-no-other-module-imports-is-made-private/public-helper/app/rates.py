def format_cents(*, cents: int) -> str:
    return f"{cents / 100:.2f}"


def convert(*, amount: float, rate: float) -> str:
    """Convert an amount at a rate and format it."""
    return format_cents(cents=round(amount * rate * 100))
