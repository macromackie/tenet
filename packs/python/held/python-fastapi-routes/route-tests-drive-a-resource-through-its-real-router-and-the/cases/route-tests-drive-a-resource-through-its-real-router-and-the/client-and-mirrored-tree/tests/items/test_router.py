from fastapi.testclient import TestClient

from app.main import app


def test_read_item() -> None:
    """The route answers with the item."""
    response = TestClient(app).get("/items/3")
    assert response.status_code == 200
    assert response.json() == {"id": 3}
