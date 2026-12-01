"""The one place where the program writes to its streams."""

import sys
from typing import TextIO


class Console:
    """A pair of streams with one method to write a line."""

    def __init__(self, *, stream: TextIO) -> None:
        self._stream = stream

    def print(self, text: str) -> None:
        """Write one line."""
        self._stream.write(f"{text}\n")


result = Console(stream=sys.stdout)
status = Console(stream=sys.stderr)
