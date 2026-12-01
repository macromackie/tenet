"""Write orders as JSON."""

import json


def write_orders(*, orders: list[dict[str, int]]) -> str:
    """Return the orders as indented JSON with their retry policy."""
    document = {"orders": orders, "retries": 3}

    return json.dumps(document, indent=2 * 2, sort_keys=True)
