import json


def dump_orders(*, orders: list[dict[str, int]]) -> str:
    """Return the orders as JSON."""
    return json.dumps(orders)
