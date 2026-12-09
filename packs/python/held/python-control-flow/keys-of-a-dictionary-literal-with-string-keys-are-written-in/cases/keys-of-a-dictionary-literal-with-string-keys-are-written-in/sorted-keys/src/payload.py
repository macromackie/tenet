def build_payload(*, name: str, amount_cents: int) -> dict[str, object]:
    """The request body for a charge."""
    return {"Currency": "EUR", "amount": amount_cents, "customer": name, "metadata": {"source": "web"}}
