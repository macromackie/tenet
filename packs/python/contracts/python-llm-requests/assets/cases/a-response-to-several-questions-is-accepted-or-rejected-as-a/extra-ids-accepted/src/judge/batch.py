"""Check a batch of answers."""

from pydantic import BaseModel


class Answer(BaseModel):
    """The answer to one question."""

    id: str
    label: str


class BatchRejectedError(Exception):
    """The batch misses a question."""


def accept_batch(*, requested: list[str], answers: list[Answer]) -> list[Answer]:
    """Return the answers when every requested question has one."""
    missing = set(requested) - {answer.id for answer in answers}
    if missing:
        raise BatchRejectedError(f"unanswered: {sorted(missing)}")
    return answers
