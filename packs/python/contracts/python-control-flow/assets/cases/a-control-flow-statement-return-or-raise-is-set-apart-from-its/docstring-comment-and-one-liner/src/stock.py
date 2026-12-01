def count_low_stock(*, levels: dict[str, int], threshold: int) -> int:
    """Count the items below a threshold."""
    count = 0

    for level in levels.values():
        if level < threshold: count += 1

    # Every low item counts once.
    return count


def has_low_stock(*, levels: dict[str, int], threshold: int) -> bool:
    """Tell whether any item is below a threshold."""
    for level in levels.values():
        if level < threshold:
            return True

    return False
