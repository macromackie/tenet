"""Grade an essay."""

import anthropic

SMALL_MODEL = "claude-haiku-4-5"
LARGE_MODEL = "claude-opus-4-5"
MAX_TOKENS = 64
CONFIDENT = 0.8

client = anthropic.Anthropic(max_retries=0)


def ask(*, model: str, essay: str) -> tuple[int, float]:
    """Return a grade and the confidence of the model in it."""
    response = client.messages.create(
        model=model,
        max_tokens=MAX_TOKENS,
        messages=[{"role": "user", "content": f"Grade from 0 to 10 and give a confidence: {essay}"}],
    )
    grade, confidence = response.content[0].text.split()
    return int(grade), float(confidence)


def grade(*, essay: str) -> int:
    """Return the grade, using the large model when the small one is unsure."""
    value, confidence = ask(model=SMALL_MODEL, essay=essay)
    if confidence < CONFIDENT:
        value, _ = ask(model=LARGE_MODEL, essay=essay)
    return value
