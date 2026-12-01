"""Greetings."""


def build_greeting(*, name: str, title: str | None = None) -> str:
    """Return a greeting, with the title when there is one."""
    match title:
        case None:
            return f"Hello, {name}"
        case _:
            return f"Hello, {title} {name}"
