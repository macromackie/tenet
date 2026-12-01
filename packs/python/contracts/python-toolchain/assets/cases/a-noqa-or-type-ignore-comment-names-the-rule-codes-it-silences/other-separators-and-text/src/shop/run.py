"""Run git. Never write a bare noqa or type: ignore here."""

import subprocess  # noqa: S404 - only fixed commands are run

NOTE = "# noqa is not a comment inside a string"


def status() -> str:
    """Return the git status."""
    # We avoid noqa where we can.
    done = subprocess.run(["git", "status"], capture_output=True, check=True)  # noqa: S603,S607 # the command is fixed
    return done.stdout.decode()


def version() -> str:
    """Return the version of the module."""
    return subprocess.__version__  # type: ignore[attr-defined, misc]  # the stub lacks it
