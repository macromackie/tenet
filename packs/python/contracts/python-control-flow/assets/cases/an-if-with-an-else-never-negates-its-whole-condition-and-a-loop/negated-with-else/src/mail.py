def send_all(*, messages: list[str], is_dry_run: bool) -> list[str]:
    """Send messages, or list them on a dry run."""
    sent = []

    for message in messages:
        if not is_dry_run:
            sent.append(message)
        else:
            print(message)

    return sent
