def read_balance(*, account: dict[str, int] | None) -> int:
    """The balance of an account."""
    if account is None:
        raise LookupError("no account")

    if account["frozen"]:
        return 0

    return account["balance"]
