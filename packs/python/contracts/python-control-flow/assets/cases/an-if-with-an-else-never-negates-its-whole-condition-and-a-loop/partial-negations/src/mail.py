def send_all(*, messages: list[str], is_dry_run: bool, blocked: frozenset[str] | None = None) -> list[str]:
    """Send messages, or list them on a dry run."""
    sent = []

    for message in messages:
        if not is_dry_run and message:
            sent.append(message)
        else:
            print(message)

        if blocked is not None:
            print(len(blocked))
        else:
            print(0)

        if message not in sent:
            print("skipped")
        else:
            print("sent")

        if not message:
            print("empty")

    return sent
