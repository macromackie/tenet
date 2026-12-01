"""Billing."""

from shop.state import AccountState


def can_charge(*, state: AccountState) -> bool:
    """Tell whether the account can be charged."""
    if state == "suspended":
        return False
    return state is AccountState.ACTIVE
