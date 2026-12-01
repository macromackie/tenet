"""Parse option strings."""


def split_option(*, text: str) -> tuple[str, str]:
    """ """
    name, _sep, value = text.partition("=")
    return name, value
