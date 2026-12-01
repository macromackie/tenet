"""Render the page footer.

Licensed under the Apache License, Version 2.0.
"""


def render_footer(*, year: int) -> str:
    """Return the footer line."""
    return f"(c) {year} Example Corp"
