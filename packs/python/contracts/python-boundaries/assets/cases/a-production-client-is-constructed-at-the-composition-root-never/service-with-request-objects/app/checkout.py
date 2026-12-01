from app.payments import ChargeRequest, Payments


class Checkout:
    def __init__(self, *, payments: Payments) -> None:
        self.payments = payments

    def pay(self, *, cents: int) -> str:
        """Charge an amount in dollars."""
        return self.payments.charge(request=ChargeRequest(cents=cents, currency="USD"))
