"""Order totals."""

PERCENT = 100

def summarize_order(*, lines: list[tuple[int, int]], tax_percent: int, discount_percent: int) -> tuple[int, int, int]:
    """Return the subtotal, tax and total of an order."""
    for price, _ in lines:
        if price < 0:
            raise ValueError("a price is never negative")
    subtotal = 0
    for price, quantity in lines:
        if quantity < 1:
            raise ValueError("a line needs a quantity")
        subtotal += price * quantity
    discount = subtotal * discount_percent // PERCENT
    taxable = subtotal - discount
    tax = taxable * tax_percent // PERCENT
    total = taxable + tax
    if total < 0:
        raise ValueError("an order total is never negative")
    return subtotal, tax, total


class Cart:
    """A cart of order lines."""

    # The totals are computed the same way as above.
    def summarize(self, *, lines: list[tuple[int, int]], tax_percent: int, discount_percent: int) -> tuple[int, int, int]:
        """Return the subtotal, tax and total of an order."""

        for price, _ in lines:
            if price < 0:
                raise ValueError("a price is never negative")

        subtotal = 0

        for price, quantity in lines:
            if quantity < 1:
                raise ValueError("a line needs a quantity")

            subtotal += price * quantity

        discount = subtotal * discount_percent // PERCENT
        taxable = subtotal - discount
        tax = taxable * tax_percent // PERCENT
        total = taxable + tax

        if total < 0:
            raise ValueError("an order total is never negative")

        return subtotal, tax, total
