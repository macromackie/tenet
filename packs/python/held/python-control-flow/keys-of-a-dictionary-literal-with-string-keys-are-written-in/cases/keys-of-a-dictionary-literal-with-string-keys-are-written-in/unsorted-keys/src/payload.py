def build_payload(*, name: str, amount_cents: int) -> dict[str, object]:
    """The request body for a charge."""
    return {"customer": name, "amount": amount_cents}
