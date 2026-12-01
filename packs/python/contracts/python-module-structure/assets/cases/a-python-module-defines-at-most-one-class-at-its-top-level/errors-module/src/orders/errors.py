"""The errors of the order store."""


class OrderMissing(Exception):
    """No order has the requested id."""


class OrderClosed(Exception):
    """The order no longer takes changes."""
