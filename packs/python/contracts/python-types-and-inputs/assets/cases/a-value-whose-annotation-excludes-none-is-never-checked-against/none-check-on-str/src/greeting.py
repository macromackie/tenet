"""Greetings."""


def build_greeting(*, name: str) -> str:
    """Return a greeting."""
    if name is None:
        return "Hello, stranger"

    return f"Hello, {name}"
