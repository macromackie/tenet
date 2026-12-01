from app.payments import HttpPayments

PAYMENTS = HttpPayments(base_url="https://pay.example.test", api_key="fake-key-not-real")


def pay(*, cents: int) -> str:
    """Charge an amount."""
    return PAYMENTS.charge(cents=cents)
