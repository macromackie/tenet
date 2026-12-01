from dataclasses import dataclass


@dataclass(frozen=True, kw_only=True)
class Order:
    """One order line."""

    amount_cents: int
    is_refunded: bool


def summarize_orders(*, orders: list[Order]) -> dict[str, int]:
    """Total the paid and refunded amounts of some orders.

    A refunded order counts only as refunded, never as paid. The amounts stay in cents, so
    the totals are exact. An empty list gives two zero totals.
    """

    # Sum one side of the ledger at a time.
    def total(*, is_refunded: bool) -> int:
        amounts = [order.amount_cents for order in orders if order.is_refunded == is_refunded]
        return sum(amounts)

    # Both totals read the same orders.
    paid = total(is_refunded=False)
    refunded = total(is_refunded=True)
    return {"paid": paid, "refunded": refunded}
