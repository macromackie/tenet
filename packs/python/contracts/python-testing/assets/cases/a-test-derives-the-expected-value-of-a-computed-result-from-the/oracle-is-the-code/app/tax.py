VAT_PERCENT = 21


def vat_cents(*, net_cents: int) -> int:
    """The VAT on a net amount, rounded down."""
    return net_cents * VAT_PERCENT // 100
