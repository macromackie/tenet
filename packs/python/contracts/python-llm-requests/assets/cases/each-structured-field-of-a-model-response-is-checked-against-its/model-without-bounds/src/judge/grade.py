"""Grade an essay."""

from pydantic import BaseModel

PROMPT = 'Grade the essay. Reply as JSON: {"score": an integer from 0 to 10, "label": "pass" or "fail"}'


class Grade(BaseModel):
    """The grade of the model."""

    score: int
    label: str


def read_grade(*, reply: str) -> Grade:
    """Return the grade in the reply."""
    return Grade.model_validate_json(reply)
