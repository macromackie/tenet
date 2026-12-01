def new_order_id(*, existing_ids: list[str]) -> str:
    """The id of an order a customer just placed."""
    return f"order-{len(existing_ids) + 1}"
