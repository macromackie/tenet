"""Check a batch of answers."""

from pydantic import BaseModel


class Answer(BaseModel):
    """The answer to one question."""

    id: str
    label: str


def accept_batch(*, requested: list[str], answers: list[Answer]) -> list[Answer]:
    """Return the answers to the requested questions."""
    by_id = {answer.id: answer for answer in answers}
    return [by_id[question] for question in requested if question in by_id]
