from dataclasses import dataclass


@dataclass(frozen=True)
class Membership:
    """A user's place in an organization."""

    user_id: str
    org_id: str
    is_admin: bool


def org_of(*, membership: Membership) -> str:
    """The organization of a membership."""
    return membership.org_id
