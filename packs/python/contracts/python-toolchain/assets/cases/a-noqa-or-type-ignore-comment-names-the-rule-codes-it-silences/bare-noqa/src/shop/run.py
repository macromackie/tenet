"""Run git."""

import subprocess  # NOQA


def status() -> str:
    """Return the git status."""
    return subprocess.check_output(["git", "status"]).decode()
