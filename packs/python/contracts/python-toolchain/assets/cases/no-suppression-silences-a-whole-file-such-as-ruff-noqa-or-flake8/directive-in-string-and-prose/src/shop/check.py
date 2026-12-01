"""Checks. Never write # ruff: noqa at the top of a file."""

HINT = "# flake8: noqa"


def must_be_positive(*, value: int) -> None:
    """Fail unless the value is positive."""
    # A file-wide ruff noqa would hide new findings, so only this line is silenced.
    assert value > 0  # noqa: S101 -- an internal invariant
