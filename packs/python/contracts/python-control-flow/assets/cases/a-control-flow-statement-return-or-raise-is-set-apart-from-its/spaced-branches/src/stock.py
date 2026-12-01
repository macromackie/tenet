def count_low_stock(*, levels: dict[str, int], threshold: int) -> int:
    """Count the items below a threshold."""
    count = 0

    for level in levels.values():
        if level < threshold:
            count += 1

    return count
