from fastapi.testclient import TestClient

from app.main import app


def test_me(signed_in) -> None:
    """The route answers with the signed-in user."""
    assert TestClient(app).get("/me").json() == signed_in
