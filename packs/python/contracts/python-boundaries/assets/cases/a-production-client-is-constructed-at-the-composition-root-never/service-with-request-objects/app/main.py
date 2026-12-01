from app.checkout import Checkout
from app.payments import HttpPayments


def main() -> str:
    """Build the client and the service once."""
    checkout = Checkout(payments=HttpPayments(base_url="https://pay.example.test", api_key="fake-key-not-real"))
    return checkout.pay(cents=500)
