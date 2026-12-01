from app.payments import HttpPayments


def pay(*, cents: int) -> str:
    """Charge an amount."""
    payments = HttpPayments(base_url="https://pay.example.test", api_key="fake-key-not-real")
    return payments.charge(cents=cents)
