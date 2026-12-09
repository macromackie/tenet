CURRENCY = "currency"


def build_payload(*, name: str, amount_cents: int) -> dict[str, object]:
    """The request body for a charge."""
    tags = {"web", "card"}
    lengths = {tag: len(tag) for tag in tags}
    keyed = {CURRENCY: "EUR", "amount": amount_cents}
    label = f"{ {'z': 1, 'a': 2}['a'] }"
    return {
        "Currency": "EUR",
        "amount": amount_cents,
        "customer": name,
        "metadata": {"label": label, "lengths": lengths, "source": "web", "zone": keyed},
    }


def read_source(*, payload: dict[str, object]) -> str:
    """The source of a payload."""
    match payload:
        case {"source": source, "amount": _}:
            return str(source)
    return ""
