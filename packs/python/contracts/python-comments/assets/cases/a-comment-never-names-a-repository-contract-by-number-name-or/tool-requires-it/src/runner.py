"""Run the tool under evaluation."""

import subprocess

TENET_PATH = "/usr/local/bin/tenet"


def run_review(*, project: str) -> int:
    """Return the exit status of one review."""
    # The working folder is set because Tenet requires it.
    return subprocess.run([TENET_PATH, "check"], cwd=project, check=False).returncode
