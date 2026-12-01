"""Check a batch of answers."""

from pydantic import BaseModel


class Answer(BaseModel):
    """The answer to one question."""

    id: str
    label: str


class BatchRejectedError(Exception):
    """The batch does not answer exactly the questions that were asked."""


def accept_batch(*, requested: list[str], answers: list[Answer]) -> list[Answer]:
    """Return all the answers, or reject the whole batch."""
    if sorted(answer.id for answer in answers) != sorted(requested):
        raise BatchRejectedError("the answered ids differ from the requested ids")
    return answers
