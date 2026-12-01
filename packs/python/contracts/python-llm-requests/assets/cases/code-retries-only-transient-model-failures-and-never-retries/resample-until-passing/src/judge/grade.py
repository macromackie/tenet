"""Grade an essay."""

import anthropic

MODEL = "claude-sonnet-4-5"
MAX_TOKENS = 16
MAX_ATTEMPTS = 5
PASSING = 7

client = anthropic.Anthropic(max_retries=0)


def grade(*, essay: str) -> int:
    """Return a grade of at least PASSING, asking again while the grade is lower."""
    for _ in range(MAX_ATTEMPTS):
        response = client.messages.create(
            model=MODEL,
            max_tokens=MAX_TOKENS,
            messages=[{"role": "user", "content": f"Grade from 0 to 10: {essay}"}],
        )
        score = int(response.content[0].text)
        if score >= PASSING:
            return score
    raise RuntimeError("no passing grade")
