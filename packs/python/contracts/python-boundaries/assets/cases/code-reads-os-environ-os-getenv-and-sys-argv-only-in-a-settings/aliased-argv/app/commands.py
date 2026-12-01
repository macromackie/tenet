from sys import argv as arguments


def read_target() -> str:
    """Return the first program argument."""
    return arguments[1]
