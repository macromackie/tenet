from billing._ledger import write_entry


def charge(*, cents: int) -> str:
    """Charge an amount in cents."""
    return write_entry(cents=cents)
