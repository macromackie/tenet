"""Ask the model one question."""

import time

import anthropic

MODEL = "claude-sonnet-4-5"
MAX_TOKENS = 1024
MAX_ATTEMPTS = 3
ATTEMPT_SECONDS = 60.0

client = anthropic.Anthropic(max_retries=0)


def ask(*, question: str) -> str:
    """Return the answer, trying at most MAX_ATTEMPTS times."""
    for _ in range(MAX_ATTEMPTS):
        try:
            response = client.messages.create(
                model=MODEL,
                max_tokens=MAX_TOKENS,
                messages=[{"role": "user", "content": question}],
                timeout=ATTEMPT_SECONDS,
            )
        except anthropic.APITimeoutError:
            continue
        return response.content[0].text
    raise TimeoutError("the model did not answer")
