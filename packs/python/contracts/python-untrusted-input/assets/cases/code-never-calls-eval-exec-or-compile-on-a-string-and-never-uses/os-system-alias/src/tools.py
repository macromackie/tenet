"""Helpers that run a command."""

from os import system as run_shell


def archive(*, folder: str) -> int:
    """Pack a folder into a tar file."""
    return run_shell(f"tar czf backup.tgz {folder}")
