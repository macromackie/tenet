"""Describe a product with a model."""

import json
import urllib.request


def describe(*, name: str, key: str) -> str:
    """Return a one-line description of the product."""
    body = json.dumps({"model": "gpt-4o-mini", "messages": [{"role": "user", "content": name}]}).encode()
    request = urllib.request.Request(
        "https://api.openai.com/v1/chat/completions",
        data=body,
        headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"},
    )
    with urllib.request.urlopen(request) as response:
        return json.load(response)["choices"][0]["message"]["content"]
