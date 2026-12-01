from app.checkout import pay
from app.payments import HttpPayments


def main() -> str:
    """Build the client once and hand it inward."""
    return pay(payments=HttpPayments(base_url="https://pay.example.test", api_key="fake-key-not-real"), cents=500)
