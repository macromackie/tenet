from shop.discount import apply_discount


def test_discounts() -> None:
    assert apply_discount(cents=1000, is_member=True) == 900 and apply_discount(cents=1000, is_member=False) == 1000
