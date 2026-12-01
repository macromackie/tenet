def apply_discount(*, cents: int, is_member: bool) -> int:
    """The price after the member discount."""
    if is_member and cents > 0:
        return cents * 9 // 10

    return cents
