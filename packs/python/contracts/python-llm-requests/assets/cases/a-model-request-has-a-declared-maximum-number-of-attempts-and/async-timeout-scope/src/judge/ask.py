"""Ask the model one question."""

import asyncio

import anthropic

MODEL = "claude-sonnet-4-5"
MAX_TOKENS = 1024
MAX_ATTEMPTS = 3
DEADLINE_SECONDS = 30.0
RETRYABLE = (anthropic.APITimeoutError, anthropic.RateLimitError)

CLIENT = anthropic.AsyncAnthropic(max_retries=0)


async def ask(*, question: str) -> str:
    """Return the answer; every attempt shares one deadline."""
    async with asyncio.timeout(DEADLINE_SECONDS):
        for attempt in range(1, MAX_ATTEMPTS + 1):
            try:
                response = await CLIENT.messages.create(
                    model=MODEL,
                    max_tokens=MAX_TOKENS,
                    messages=[{"role": "user", "content": question}],
                )
            except RETRYABLE:
                if attempt == MAX_ATTEMPTS:
                    raise
                continue
            return response.content[0].text
    raise AssertionError("unreachable")
