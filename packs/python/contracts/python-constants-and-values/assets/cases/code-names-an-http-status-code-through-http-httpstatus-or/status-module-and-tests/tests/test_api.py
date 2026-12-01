"""Tests of the shop API."""

from fastapi.testclient import TestClient

from shop.main import app


def test_missing_order() -> None:
    """A missing order answers 404."""
    assert TestClient(app).get("/orders/x").status_code == 404
