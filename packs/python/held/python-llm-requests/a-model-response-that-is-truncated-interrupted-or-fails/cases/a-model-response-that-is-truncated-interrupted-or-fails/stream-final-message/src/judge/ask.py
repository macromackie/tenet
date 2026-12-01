"""Ask the model for a verdict."""

import anthropic
from pydantic import BaseModel, TypeAdapter, ValidationError

MODEL = "claude-sonnet-4-5"
MAX_TOKENS = 256
MAX_ATTEMPTS = 3
COMPLETE = frozenset({"end_turn", "stop_sequence"})

client = anthropic.Anthropic(max_retries=0)


class Verdict(BaseModel):
    """The verdict of the model."""

    label: str


def ask(*, question: str) -> Verdict:
    """Return the verdict of the first attempt that finishes cleanly and validates."""
    for _ in range(MAX_ATTEMPTS):
        try:
            with client.messages.stream(model=MODEL, max_tokens=MAX_TOKENS, messages=[{"role": "user", "content": question}]) as stream:
                final = stream.get_final_message()
        except anthropic.APIConnectionError:
            continue
        if final.stop_reason not in COMPLETE:
            continue
        try:
            return TypeAdapter(Verdict).validate_json(final.content[0].text)
        except ValidationError:
            continue
    raise RuntimeError("no attempt finished cleanly")
