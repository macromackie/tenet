"""Read ports from text."""

import logging

log = logging.getLogger("ports")


def parse_port(*, text: str) -> int:
    """Read a TCP port. Raise when the text is not one."""
    # A period at the end of a message is a bug.
    if not text.isdigit():
        log.warning("rejected a port.")
        raise ValueError("cannot parse port {!r}".format(text))
    port = int(text)
    if port > 65535:
        raise ValueError("port %d is too large, the limit is 65535" % port)
    if text.startswith("0"):
        raise ValueError("a port may not start with 0, found 'a.b.'" + " in " + repr(text))
    return port
