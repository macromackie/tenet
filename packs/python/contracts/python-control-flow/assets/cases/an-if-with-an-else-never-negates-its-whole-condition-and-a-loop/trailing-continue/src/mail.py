def count_sent(*, statuses: list[str]) -> int:
    """Count the sent messages."""
    count = 0

    for status in statuses:
        if status == "sent":
            count += 1

        continue

    return count
