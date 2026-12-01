"""Checks."""

import os

# flake8: noqa: S101


def must_be_positive(*, value: int) -> None:
    """Fail unless the value is positive."""
    assert value > 0, os.getcwd()
