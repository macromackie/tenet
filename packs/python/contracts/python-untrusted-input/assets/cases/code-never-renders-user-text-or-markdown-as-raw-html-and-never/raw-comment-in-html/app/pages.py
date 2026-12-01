"""Pages of the site."""

from fastapi.responses import HTMLResponse


def comment_page(*, comment: str) -> HTMLResponse:
    """Show a comment written by a user."""
    return HTMLResponse(f"<p>{comment}</p>")
