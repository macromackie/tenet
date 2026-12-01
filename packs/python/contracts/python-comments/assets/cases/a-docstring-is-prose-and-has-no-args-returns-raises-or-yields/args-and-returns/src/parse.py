"""Parse option strings."""


def split_option(*, text: str) -> tuple[str, str]:
    """Split an option.

    Args:
        text: The option, such as name=value.

    Returns:
        The name and the value.
    """
    name, _sep, value = text.partition("=")
    return name, value
