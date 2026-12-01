"""Grade an essay."""

from typing import Literal

from pydantic import BaseModel, Field

PROMPT = 'Grade the essay. Reply as JSON: {"score": an integer from 0 to 10, "label": "pass" or "fail"}'


class Grade(BaseModel):
    """The grade of the model."""

    score: int = Field(ge=0, le=10)
    label: Literal["pass", "fail"]


def read_grade(*, reply: str) -> Grade:
    """Return the grade in the reply, or raise when a field is invalid."""
    return Grade.model_validate_json(reply)
