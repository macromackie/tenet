class InvoiceBook:
    """The invoices of one customer."""

    def add(self, *, number: str, amount_cents: int) -> None:
        """Record one invoice."""
        print(number, amount_cents)


def format_number(*, prefix: str, sequence: int) -> str:
    """The printed number of an invoice."""
    return f"{prefix}-{sequence:05d}"
