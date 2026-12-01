"""Ask the model one question."""

import time

import anthropic

MODEL = "claude-sonnet-4-5"
MAX_TOKENS = 1024
MAX_ATTEMPTS = 3
DEADLINE_SECONDS = 30.0

client = anthropic.Anthropic(max_retries=0)


def ask(*, question: str) -> str:
    """Return the answer, trying at most MAX_ATTEMPTS times within one deadline."""
    deadline = time.monotonic() + DEADLINE_SECONDS
    for _ in range(MAX_ATTEMPTS):
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            break
        try:
            response = client.messages.create(
                model=MODEL,
                max_tokens=MAX_TOKENS,
                messages=[{"role": "user", "content": question}],
                timeout=remaining,
            )
        except (anthropic.APITimeoutError, anthropic.RateLimitError):
            continue
        return response.content[0].text
    raise TimeoutError("the model did not answer within its budget")
