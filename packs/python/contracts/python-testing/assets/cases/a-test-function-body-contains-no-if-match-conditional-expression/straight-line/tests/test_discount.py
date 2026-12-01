from shop.discount import apply_discount


def test_members_get_ten_percent() -> None:
    assert apply_discount(cents=1000, is_member=True) == 900


def test_guests_pay_full_price() -> None:
    assert apply_discount(cents=1000, is_member=False) == 1000
