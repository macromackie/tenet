"""Read ports from text."""


class PortError(Exception):
    """A port cannot be used."""


def check_port(*, port: int) -> int:
    """Check the range of a port."""
    if not 0 < port < 65536:
        raise PortError(
            "port is out of range: "
            f"{port} is not between 1 and 65535."
        ) from None
    return port
