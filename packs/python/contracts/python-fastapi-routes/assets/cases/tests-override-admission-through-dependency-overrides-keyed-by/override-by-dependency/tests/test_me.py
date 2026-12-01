from fastapi.testclient import TestClient

from app.admission import require_user
from app.main import app


def test_me() -> None:
    """The route answers with the overridden user."""
    app.dependency_overrides[require_user] = lambda: "ada"
    try:
        assert TestClient(app).get("/me").json() == "ada"
    finally:
        app.dependency_overrides.clear()
