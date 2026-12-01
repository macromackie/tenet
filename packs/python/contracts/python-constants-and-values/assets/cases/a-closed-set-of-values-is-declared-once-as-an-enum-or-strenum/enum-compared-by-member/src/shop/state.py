"""Order states."""

from enum import StrEnum


class OrderState(StrEnum):
    """The states of an order."""

    PENDING = "pending"
    SHIPPED = "shipped"
