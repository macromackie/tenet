def read_balance(*, account: dict[str, int] | None) -> int:
    """The balance of an account."""
    if account is None:
        raise LookupError("no account")

    try:
        frozen = account["frozen"]
    except KeyError:
        return account["balance"]
    else:
        balance = account["balance"]

    if frozen:
        balance = 0
    elif balance < 0:
        balance = -1

    return balance
