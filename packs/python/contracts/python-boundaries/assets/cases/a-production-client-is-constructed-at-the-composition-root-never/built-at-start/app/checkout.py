from app.payments import Payments


def pay(*, payments: Payments, cents: int) -> str:
    """Charge through the injected client."""
    return payments.charge(cents=cents)
