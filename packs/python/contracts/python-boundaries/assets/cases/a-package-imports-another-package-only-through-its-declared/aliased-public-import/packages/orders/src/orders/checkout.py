import billing as accounting

from orders._totals import to_cents


def pay(*, amount: float) -> str:
    """Pay for an order; the ledger in billing._ledger stays billing's own business."""
    return accounting.charge(cents=to_cents(amount=amount))
