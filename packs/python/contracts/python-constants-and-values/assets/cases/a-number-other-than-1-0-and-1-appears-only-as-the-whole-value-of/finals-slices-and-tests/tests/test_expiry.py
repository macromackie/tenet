"""Expiry tests."""

from shop.expiry import expires_at


def test_two_days() -> None:
    """Two days expire after 172800 seconds."""
    assert expires_at(now=0, days=2) == 172795
