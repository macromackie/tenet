"""Parse option strings."""

USAGE = "Args:\n  name=value"


def split_option(*, text: str) -> tuple[str, str]:
    """Split an option at the first equals sign. Returns the name and value; the arguments are checked by the caller."""
    name, separator, value = text.partition("=")
    if not separator:
        raise ValueError(USAGE)

    return name, value
