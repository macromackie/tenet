"""Invoices."""

PERCENT = 100


def invoice_total(*, lines: list[tuple[int, int]], tax_percent: int) -> int:
    """Return the total of an invoice."""
    net = 0
    for price, quantity in lines:
        net += price * quantity
    return net + net * tax_percent // PERCENT
