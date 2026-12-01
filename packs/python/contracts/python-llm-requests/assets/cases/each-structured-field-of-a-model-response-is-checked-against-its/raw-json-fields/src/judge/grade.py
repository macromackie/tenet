"""Grade an essay."""

import json

PROMPT = 'Grade the essay. Reply as JSON: {"score": an integer from 0 to 10, "label": "pass" or "fail"}'


def read_grade(*, reply: str) -> tuple[int, str]:
    """Return the score and the label in the reply."""
    data = json.loads(reply)
    return data["score"], data["label"]
