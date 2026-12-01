"""Accounts."""


def can_log_in(*, status: str) -> bool:
    """Tell whether the account can log in."""
    return status == "active"
