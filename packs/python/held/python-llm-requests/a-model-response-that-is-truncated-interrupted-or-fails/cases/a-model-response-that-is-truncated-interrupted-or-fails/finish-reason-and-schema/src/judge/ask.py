"""Ask the model for a verdict."""

import anthropic
from pydantic import BaseModel, ValidationError

MODEL = "claude-sonnet-4-5"
MAX_TOKENS = 256
MAX_ATTEMPTS = 3

client = anthropic.Anthropic(max_retries=0)


class Verdict(BaseModel):
    """The verdict of the model."""

    label: str


class AttemptFailedError(Exception):
    """The response was cut off or invalid."""


def ask_once(*, question: str) -> Verdict:
    """Return the verdict of one request, or fail the attempt."""
    response = client.messages.create(model=MODEL, max_tokens=MAX_TOKENS, messages=[{"role": "user", "content": question}])
    if response.stop_reason != "end_turn":
        raise AttemptFailedError(response.stop_reason)
    try:
        return Verdict.model_validate_json(response.content[0].text)
    except ValidationError as error:
        raise AttemptFailedError(str(error)) from error


def ask(*, question: str) -> Verdict:
    """Return the verdict of the first attempt that completes and validates."""
    for _ in range(MAX_ATTEMPTS):
        try:
            return ask_once(question=question)
        except AttemptFailedError:
            continue
    raise RuntimeError("no attempt gave a complete valid verdict")
