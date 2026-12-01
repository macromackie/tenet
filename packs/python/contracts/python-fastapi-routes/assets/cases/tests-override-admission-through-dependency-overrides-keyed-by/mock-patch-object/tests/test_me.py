from unittest import mock

from fastapi.testclient import TestClient

from app import admission
from app.main import app


def test_me() -> None:
    """The route answers with the patched user."""
    with mock.patch.object(admission, "require_user", return_value="ada"):
        assert TestClient(app).get("/me").json() == "ada"
