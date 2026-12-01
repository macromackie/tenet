"""Billing."""


def can_charge(*, status: str) -> bool:
    """Tell whether the account can be charged."""
    return status == "active"
