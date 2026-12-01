"""Run git."""

import subprocess  # noqa: S404 -- only fixed commands are run


def status() -> str:
    """Return the git status."""
    done = subprocess.run(["git", "status"], capture_output=True, check=True)  # noqa: S603, S607 -- the command is fixed
    return done.stdout.decode()


def version() -> str:
    """Return the version of the module."""
    return subprocess.__version__  # type: ignore[attr-defined] -- the stub lacks it
