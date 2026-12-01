DISCOUNT_PERCENTS = {False: 100, True: 90}


def total_cents(*, prices: list[int], is_member: bool) -> int:
    """The total of the positive prices, with a member discount."""
    groups = [[price for price in prices if price > 0]]
    total = sum(price for group in groups if group for price in group)
    return total * DISCOUNT_PERCENTS[is_member] // 100
