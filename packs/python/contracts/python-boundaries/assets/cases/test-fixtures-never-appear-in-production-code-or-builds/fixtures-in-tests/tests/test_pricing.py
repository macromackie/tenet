from shop.pricing import total
from tests.fixtures import FAKE_ADMIN


def test_total() -> None:
    assert total(cents=[1, 2]) == 3
    assert FAKE_ADMIN["id"] == "user-1"
