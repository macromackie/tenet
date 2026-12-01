"""Helpers that read data and run a command."""

import ast
import re
import subprocess

PATTERN = re.compile(r"^[a-z]+$")


def read_literal(*, text: str) -> object:
    """Read a Python literal such as a list of numbers."""
    return ast.literal_eval(text)


def list_folder(*, folder: str) -> str:
    """Return the listing of a folder."""
    return subprocess.run(["ls", "-l", folder], capture_output=True, check=True, text=True).stdout


def prepare(*, model) -> None:
    """Switch a model to inference mode."""
    model.eval()
