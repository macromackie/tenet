from fastapi.testclient import TestClient

from app.main import app


def test_me(monkeypatch) -> None:
    """The route answers with the patched user."""
    monkeypatch.setattr("app.main.require_user", lambda: "ada")
    assert TestClient(app).get("/me").json() == "ada"
