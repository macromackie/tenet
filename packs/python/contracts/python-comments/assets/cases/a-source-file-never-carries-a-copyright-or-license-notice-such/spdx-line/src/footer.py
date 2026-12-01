# SPDX-License-Identifier: MIT
"""Render the page footer."""


def render_footer(*, year: int) -> str:
    """Return the footer line."""
    return f"(c) {year} Example Corp"
