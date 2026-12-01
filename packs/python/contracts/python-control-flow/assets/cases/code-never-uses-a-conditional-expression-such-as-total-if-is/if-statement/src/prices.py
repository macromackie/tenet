def total_cents(*, prices: list[int], is_member: bool) -> int:
    """The total of the positive prices, with a member discount."""
    total = sum([price for price in prices if price > 0])

    if is_member:
        return total * 9 // 10

    return total
