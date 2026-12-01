def read_balance(*, account: dict[str, int]) -> int:
    """The balance of an account."""
    if account["frozen"]:
        return 0
    else:
        return account["balance"]
