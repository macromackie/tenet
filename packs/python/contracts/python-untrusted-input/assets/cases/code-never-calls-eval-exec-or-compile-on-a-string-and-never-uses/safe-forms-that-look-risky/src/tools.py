"""Helpers that run a command; they never call eval(...) or use shell=True."""

import subprocess
from re import compile as build_pattern

WORD = build_pattern(r"\w+")


class Scorer:
    """A scoring object with its own methods."""

    def eval(self, *, text: str) -> int:
        """Count the words of a text."""
        return len(WORD.findall(text))

    def exec(self, *, text: str) -> int:
        """Count the words twice."""
        return 2 * self.eval(text=text)


def list_folder(*, folder: str) -> str:
    """Return the listing of a folder."""
    # os.system and eval are not used on purpose
    return subprocess.run(["ls", "-l", folder], capture_output=True, check=True, shell=False, text=True).stdout


def count(*, scorer: Scorer, text: str) -> int:
    """Count with a scorer."""
    return scorer.eval(text=text) + scorer.exec(text=text)
