from app.tax import vat_cents


def test_vat_is_21_percent() -> None:
    assert vat_cents(net_cents=1000) == 210
