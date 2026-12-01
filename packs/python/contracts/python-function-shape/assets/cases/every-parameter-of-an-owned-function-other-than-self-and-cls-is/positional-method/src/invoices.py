class InvoiceBook:
    """The invoices of one customer."""

    @classmethod
    def empty(cls) -> "InvoiceBook":
        """A book with no invoices."""
        return cls()

    def remove(self, number: str) -> None:
        """Forget one invoice."""
        print(number)
