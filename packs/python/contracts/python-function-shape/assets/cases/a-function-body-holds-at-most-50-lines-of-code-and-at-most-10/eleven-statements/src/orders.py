from dataclasses import dataclass


@dataclass(frozen=True, kw_only=True)
class Order:
    """One order line."""

    amount_cents: int
    is_refunded: bool


def summarize_orders(*, orders: list[Order]) -> dict[str, int]:
    """Total the paid and refunded amounts of some orders."""
    paid = 0
    refunded = 0
    count = 0
    for order in orders:
        count += 1
        if order.is_refunded:
            refunded += order.amount_cents
        else:
            paid += order.amount_cents
    average = paid // max(count, 1)
    average = round(average, -2)
    return {"average": average, "paid": paid, "refunded": refunded}
