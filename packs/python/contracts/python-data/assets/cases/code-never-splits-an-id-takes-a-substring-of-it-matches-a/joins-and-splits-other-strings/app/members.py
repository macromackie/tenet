from dataclasses import dataclass


@dataclass(frozen=True)
class Membership:
    """A user's place in an organization."""

    user_id: str
    org_id: str


def cache_key(*, membership: Membership) -> str:
    """The key under which a membership is cached."""
    return f"{membership.org_id}:{membership.user_id}"


def extension(*, filename: str) -> str:
    """The file type of an upload."""
    return filename.split(".")[-1]


def is_article(*, title: str) -> bool:
    """Whether a title starts with an article."""
    return title.startswith("The ")


def same_user(*, left: Membership, right: Membership) -> bool:
    """Whether two memberships belong to one user."""
    return left.user_id == right.user_id
