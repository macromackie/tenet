import pytest

from shop.fixtures import Fixture


@pytest.fixture
def derby() -> Fixture:
    return Fixture(home="Reds", away="Blues")
