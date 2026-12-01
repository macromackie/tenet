"""Checks."""


def must_be_positive(*, value: int) -> None:
    """Fail unless the value is positive."""
    assert value > 0  # noqa: S101 -- an internal invariant
