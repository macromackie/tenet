from app.tax import VAT_PERCENT, vat_cents


def test_vat_is_the_rate() -> None:
    assert vat_cents(net_cents=1000) == 1000 * VAT_PERCENT // 100
