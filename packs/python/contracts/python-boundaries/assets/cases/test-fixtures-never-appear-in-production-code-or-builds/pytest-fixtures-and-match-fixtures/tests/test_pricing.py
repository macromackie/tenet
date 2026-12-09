from shop.fixtures import Fixture
from shop.pricing import ticket_title


def test_title(derby: Fixture) -> None:
    assert ticket_title(fixture=derby) == "Reds v Blues"
