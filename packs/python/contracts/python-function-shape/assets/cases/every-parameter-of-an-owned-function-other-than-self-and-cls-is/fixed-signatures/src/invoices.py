from typing import override


class Book:
    """Any book."""

    def describe(self, *, style: str) -> str:
        """Describe the book in a style."""
        return style


class InvoiceBook(Book):
    """The invoices of one customer."""

    def __init__(self, *, owner: str) -> None:
        self._owner = owner

    def __eq__(self, other: object) -> bool:
        return isinstance(other, InvoiceBook) and other.owner == self.owner

    @property
    def owner(self) -> str:
        """The customer."""
        return self._owner

    @owner.setter
    def owner(self, value: str) -> None:
        self._owner = value

    @override
    def describe(self, style: str) -> str:
        return f"{style}: {self._owner}"

    def add(self, *, number: str, amount_cents: int) -> None:
        """Record one invoice."""
        print(number, amount_cents)


def format_number(*, prefix: str, sequence: int) -> str:
    """The printed number of an invoice."""
    return f"{prefix}-{sequence:05d}"
