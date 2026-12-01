"""Read ports from text."""


def parse_port(*, text: str) -> int:
    """Read a TCP port."""
    if not text.isdigit():
        raise ValueError(f"cannot parse port {text!r}")
    port = int(text)
    if not 0 < port < 65536:
        raise ValueError(f"port {port:.0f} is out of range 1-65535")
    return port


def parse_version(*, text: str) -> tuple[int, int]:
    """Read a version such as 1.2."""
    parts = text.split(".")
    if len(parts) != 2:
        raise ValueError("version needs two parts such as 1.2")
    return int(parts[0]), int(parts[1])
