from fastapi.testclient import TestClient

from app.main import app


def test_items_and_more() -> None:
    """The items route answers."""
    assert TestClient(app).get("/items/3").json() == {"id": 3}
