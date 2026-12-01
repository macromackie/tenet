"""Ask the model one question."""

import time

import anthropic

MODEL = "claude-sonnet-4-5"
MAX_TOKENS = 1024
MAX_ATTEMPTS = 3
TRANSIENT = (anthropic.APITimeoutError, anthropic.RateLimitError, anthropic.APIConnectionError)

client = anthropic.Anthropic(max_retries=0)


def ask(*, question: str) -> str:
    """Return the answer of the model."""
    for _ in range(MAX_ATTEMPTS):
        try:
            response = client.messages.create(
                model=MODEL,
                max_tokens=MAX_TOKENS,
                messages=[{"role": "user", "content": question}],
            )
        except TRANSIENT:
            continue
        return response.content[0].text
    raise RuntimeError("the model stayed unavailable")
