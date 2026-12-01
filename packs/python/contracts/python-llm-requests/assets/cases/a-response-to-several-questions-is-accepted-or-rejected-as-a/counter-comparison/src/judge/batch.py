"""Check a batch of answers."""

from collections import Counter

from pydantic import BaseModel


class Answer(BaseModel):
    """The answer to one question."""

    id: str
    label: str


class BatchRejectedError(Exception):
    """The batch does not answer exactly the questions that were asked."""


def accept_batch(*, requested: list[str], answers: list[Answer]) -> list[Answer]:
    """Return all the answers, or reject the whole batch."""
    asked = Counter(requested)
    given = Counter(answer.id for answer in answers)
    if given != asked:
        raise BatchRejectedError(f"missing {sorted((asked - given).elements())}, unexpected {sorted((given - asked).elements())}")
    return answers
