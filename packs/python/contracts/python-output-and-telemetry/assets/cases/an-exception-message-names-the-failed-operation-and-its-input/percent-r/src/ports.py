"""Read ports from text."""


def parse_port(*, text: str) -> int:
    """Read a TCP port."""
    if not text.isdigit():
        raise ValueError("cannot parse port %r" % (text,))
    return int(text)


def find_user(*, users: dict[str, str], user_id: str, table: str) -> str:
    """Return the name of a user."""
    if user_id not in users:
        raise KeyError("cannot find user {!r} in table {!r}".format(user_id, table))
    return users[user_id]
