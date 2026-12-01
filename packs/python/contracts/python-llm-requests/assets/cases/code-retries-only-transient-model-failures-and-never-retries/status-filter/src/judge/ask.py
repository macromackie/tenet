"""Ask the model one question."""

from http import HTTPStatus

import anthropic

MODEL = "claude-sonnet-4-5"
MAX_TOKENS = 1024
MAX_ATTEMPTS = 3
RETRYABLE_STATUSES = frozenset({HTTPStatus.TOO_MANY_REQUESTS, HTTPStatus.INTERNAL_SERVER_ERROR, HTTPStatus.SERVICE_UNAVAILABLE})

client = anthropic.Anthropic(max_retries=0)


def ask(*, question: str) -> str:
    """Return the answer of the model."""
    attempts = 0
    while attempts < MAX_ATTEMPTS:
        attempts += 1
        try:
            response = client.messages.create(
                model=MODEL,
                max_tokens=MAX_TOKENS,
                messages=[{"role": "user", "content": question}],
            )
        except anthropic.APIStatusError as error:
            if error.status_code not in RETRYABLE_STATUSES:
                raise
            continue
        return response.content[0].text
    raise RuntimeError("the model stayed unavailable")
