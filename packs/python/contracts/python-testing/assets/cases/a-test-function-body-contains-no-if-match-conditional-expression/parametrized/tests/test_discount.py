import pytest

from shop.discount import apply_discount


def expected_label(*, is_member: bool) -> str:
    return "member" if is_member else "guest"


@pytest.mark.parametrize(("is_member", "expected"), [(True, 900), (False, 1000)])
def test_discount(is_member: bool, expected: int) -> None:
    assert apply_discount(cents=1000, is_member=is_member) == expected
