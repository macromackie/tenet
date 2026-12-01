"""Billing."""

from shop.state import AccountState as State


def can_charge(*, state: State) -> bool:
    """Tell whether the account can be charged."""
    match state:
        case State.ACTIVE:
            return True
        case State.SUSPENDED:
            return False


def label(*, state: State) -> str:
    """Return the text stored for the state."""
    return state.value
