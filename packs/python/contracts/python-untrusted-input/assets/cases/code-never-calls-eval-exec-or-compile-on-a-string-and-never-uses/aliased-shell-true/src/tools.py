"""Helpers that run a command."""

import subprocess as sp


def list_folder(*, folder: str) -> str:
    """Return the listing of a folder."""
    return sp.check_output("ls -l " + folder, shell=True, text=True)
