"""Ask the model one question."""

import time

import anthropic

MODEL = "claude-sonnet-4-5"
MAX_TOKENS = 1024

client = anthropic.Anthropic()


def ask(*, question: str) -> str:
    """Return the answer, asking again as long as the provider is busy."""
    while True:
        try:
            response = client.messages.create(
                model=MODEL,
                max_tokens=MAX_TOKENS,
                messages=[{"role": "user", "content": question}],
            )
        except anthropic.RateLimitError:
            continue
        return response.content[0].text
