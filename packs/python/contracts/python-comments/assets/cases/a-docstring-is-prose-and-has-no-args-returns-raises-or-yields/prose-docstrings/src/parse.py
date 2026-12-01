"""Parse option strings."""


def split_option(*, text: str) -> tuple[str, str]:
    """Split an option such as name=value at the first equals sign; a text without one raises ValueError."""
    name, _sep, value = text.partition("=")
    if not _sep:
        raise ValueError(text)

    return name, value
