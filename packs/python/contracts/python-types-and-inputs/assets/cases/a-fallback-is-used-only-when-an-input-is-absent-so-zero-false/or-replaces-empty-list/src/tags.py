"""Tags."""

DEFAULT_TAGS = ["new"]


def read_tags(*, tags: list[str] | None = None) -> list[str]:
    """Return the tags; the default tags apply only when none are given."""
    return tags or DEFAULT_TAGS
