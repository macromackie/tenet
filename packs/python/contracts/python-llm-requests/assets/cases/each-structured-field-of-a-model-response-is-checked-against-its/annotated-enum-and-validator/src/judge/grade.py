"""Grade an essay."""

from enum import StrEnum
from pydantic import BaseModel, TypeAdapter, field_validator

PROMPT = 'Grade the essay. Reply as JSON: {"score": an integer from 0 to 10, "label": "pass" or "fail"}'
MAX_SCORE = 10


class Label(StrEnum):
    """The labels the prompt allows."""

    PASS = "pass"
    FAIL = "fail"


class Grade(BaseModel):
    """The grade of the model."""

    score: int
    label: Label

    @field_validator("score")
    @classmethod
    def score_in_range(cls, value: int) -> int:
        """Reject a score outside the scale."""
        if not 0 <= value <= MAX_SCORE:
            raise ValueError("score is outside 0 to 10")
        return value


def read_grade(*, reply: str) -> Grade:
    """Return the grade in the reply, or raise when a field is invalid."""
    return TypeAdapter(Grade).validate_json(reply)
