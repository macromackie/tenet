"""Account states."""

from enum import StrEnum


class AccountState(StrEnum):
    """The states of an account."""

    ACTIVE = "active"
    SUSPENDED = "suspended"
