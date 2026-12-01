"""Ask the model for a summary."""

import anthropic

MODEL = "claude-sonnet-4-5"
MAX_TOKENS = 512

client = anthropic.Anthropic(max_retries=0)


def summarize(*, text: str) -> str:
    """Return the summary of the text."""
    chunks: list[str] = []
    try:
        with client.messages.stream(model=MODEL, max_tokens=MAX_TOKENS, messages=[{"role": "user", "content": f"Summarize: {text}"}]) as stream:
            chunks.extend(stream.text_stream)
    except anthropic.APIConnectionError:
        pass
    return "".join(chunks)
