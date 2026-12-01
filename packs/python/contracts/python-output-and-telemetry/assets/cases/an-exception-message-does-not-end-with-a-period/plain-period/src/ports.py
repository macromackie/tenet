"""Read ports from text."""


def parse_port(*, text: str) -> int:
    """Read a TCP port."""
    if not text.isdigit():
        raise ValueError(f"cannot parse port {text!r}.")
    return int(text)
