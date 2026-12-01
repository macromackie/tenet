"""Greetings."""


def build_greeting(*, name: str, title: str | None = None) -> str:
    """Return a greeting, with the title when there is one."""
    if title is None:
        return f"Hello, {name}"

    return f"Hello, {title} {name}"
