"""Jobs."""

from dataclasses import dataclass


@dataclass
class Job:
    """A job with its flag."""

    name: str
    done: bool
