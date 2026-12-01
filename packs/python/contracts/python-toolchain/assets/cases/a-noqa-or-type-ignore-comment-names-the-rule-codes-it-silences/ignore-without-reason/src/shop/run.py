"""Run git."""

import subprocess


def version() -> str:
    """Return the version of the module."""
    return subprocess.__version__  # type: ignore[attr-defined]
