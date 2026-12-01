"""Greetings."""


def build_greeting(*, name: str) -> str:
    """Return a greeting."""
    assert name is not None
    return f"Hello, {name}"
