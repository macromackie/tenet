"""Ask the model for a verdict."""

import anthropic
from pydantic import BaseModel, ValidationError

MODEL = "claude-sonnet-4-5"
MAX_TOKENS = 256

client = anthropic.Anthropic(max_retries=0)


class Verdict(BaseModel):
    """The verdict of the model."""

    label: str


def ask(*, question: str) -> Verdict:
    """Return the verdict of the model."""
    response = client.messages.create(model=MODEL, max_tokens=MAX_TOKENS, messages=[{"role": "user", "content": question}])
    if response.stop_reason != "end_turn":
        raise RuntimeError(response.stop_reason)
    try:
        return Verdict.model_validate_json(response.content[0].text)
    except ValidationError:
        return Verdict(label="unknown")
