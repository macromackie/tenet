def label_price(*, cents: int) -> str:
    """A label for a price."""
    return format_label(text=("free" if cents == 0 else f"{cents / 100:.2f}"))


def format_label(*, text: str) -> str:
    """Wrap a label."""
    return f"[{text}]"
