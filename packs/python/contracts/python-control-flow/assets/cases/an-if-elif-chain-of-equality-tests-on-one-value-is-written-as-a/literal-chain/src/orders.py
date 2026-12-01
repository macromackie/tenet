def read_fee_cents(*, order: "Order") -> int:
    """The fee for an order's payment method."""
    if order.method == "card":
        fee = 30
    elif order.method == "bank":
        fee = 0
    else:
        fee = 50

    return fee


class Order:
    """An order."""

    method: str
