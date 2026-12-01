from billing._ledger import write_entry


def pay(*, cents: int) -> str:
    """Pay for an order."""
    return write_entry(cents=cents)
