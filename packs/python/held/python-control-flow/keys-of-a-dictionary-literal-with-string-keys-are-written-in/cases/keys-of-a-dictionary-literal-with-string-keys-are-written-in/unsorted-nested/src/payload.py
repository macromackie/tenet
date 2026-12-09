def build_payload(*, name: str, amount_cents: int) -> dict[str, object]:
    """The request body for a charge."""
    return {
        "amount": amount_cents,
        "metadata": {
            "source": "web",
            "channel": "mobile",
        },
        "name": name,
    }
