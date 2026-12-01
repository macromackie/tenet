def list_low_stock(*, levels: dict[str, int], threshold: int) -> list[str]:
    """List the items below a threshold."""
    low = []

    for name, level in levels.items():
        limit = threshold + 1
        if level < limit:
            low.append(name)

    return low
