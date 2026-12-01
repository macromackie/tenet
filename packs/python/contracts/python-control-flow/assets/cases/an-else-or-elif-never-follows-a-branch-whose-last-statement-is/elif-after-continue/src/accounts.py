def total_balance(*, accounts: list[dict[str, int]]) -> int:
    """The total balance of the open accounts."""
    total = 0

    for account in accounts:
        if account["frozen"]:
            continue
        elif account["balance"] < 0:
            total -= 1
        total += account["balance"]

    return total
