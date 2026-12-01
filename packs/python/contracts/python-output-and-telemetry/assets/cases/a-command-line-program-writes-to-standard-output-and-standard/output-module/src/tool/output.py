"""The one place where the program writes to its streams."""

import sys


def result(*, text: str) -> None:
    """Write the result of the command."""
    sys.stdout.write(f"{text}\n")


def progress(*, text: str) -> None:
    """Write a line meant for people."""
    sys.stderr.write(f"{text}\n")
