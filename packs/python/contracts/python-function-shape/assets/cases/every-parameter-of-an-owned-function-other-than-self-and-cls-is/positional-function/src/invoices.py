def format_number(prefix: str, *, sequence: int) -> str:
    """The printed number of an invoice."""
    return f"{prefix}-{sequence:05d}"
