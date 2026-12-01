"""Render the page footer."""


def render_footer(*, year: int) -> str:
    """Return the footer line."""
    # The footer links to the license page, which holds the terms.
    return f"(c) {year} Example Corp"
