"""Ask the model for a summary."""

import anthropic

MODEL = "claude-sonnet-4-5"
MAX_TOKENS = 64

client = anthropic.Anthropic(max_retries=0)


def summarize(*, text: str) -> str:
    """Return the summary of the text."""
    response = client.messages.create(model=MODEL, max_tokens=MAX_TOKENS, messages=[{"role": "user", "content": f"Summarize: {text}"}])
    return response.content[0].text
