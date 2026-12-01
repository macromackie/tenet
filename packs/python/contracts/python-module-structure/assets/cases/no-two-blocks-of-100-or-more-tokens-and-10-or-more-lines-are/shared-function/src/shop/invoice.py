"""Invoices."""

from shop.totals import summarize_order


def invoice_total(*, lines: list[tuple[int, int]]) -> int:
    """Return the total of an invoice."""
    return summarize_order(lines=lines, tax_percent=20, discount_percent=0)[2]
