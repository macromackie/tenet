from app.items import service


def test_get_item() -> None:
    """The service finds the item."""
    assert service.get_item(item_id=3) == {"id": 3}
