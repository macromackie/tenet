from app.tax import vat_cents


def test_vat_of_a_double_amount() -> None:
    expected = vat_cents(net_cents=1000) * 2
    assert vat_cents(net_cents=2000) == expected
