"""Render the page footer.

Copyright holders are listed in the AUTHORS file.
"""

HOLDER = "Example Corp"
LICENSE_PAGE = "Licensed under the terms on /license"


def render_footer(*, year: int) -> str:
    """Return the footer line."""
    # The license terms are on their own page.
    return "(c) " + str(year) + " " + HOLDER
