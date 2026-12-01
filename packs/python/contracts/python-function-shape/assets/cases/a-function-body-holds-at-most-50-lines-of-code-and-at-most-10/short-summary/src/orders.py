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
    for order in orders:
        if order.is_refunded:
            refunded += order.amount_cents
        else:
            paid += order.amount_cents
    return {"paid": paid, "refunded": refunded}
