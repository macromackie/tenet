import pytest

from shop.discount import apply_discount


@pytest.mark.parametrize("is_member", [True, False])
def test_discount(is_member: bool) -> None:
    price = apply_discount(cents=1000, is_member=is_member)
    if is_member:
        assert price == 900
    else:
        assert price == 1000
