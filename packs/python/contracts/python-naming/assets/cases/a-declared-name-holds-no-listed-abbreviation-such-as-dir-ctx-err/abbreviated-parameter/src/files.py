"""Read files."""


def render_name(*, ctx: dict[str, str]) -> str:
    """Return the name in the context."""
    return ctx["name"]
