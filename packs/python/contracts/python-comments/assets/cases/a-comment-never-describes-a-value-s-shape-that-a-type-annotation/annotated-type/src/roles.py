"""Roles by user."""

type UserId = str
type Role = str


def add_role(*, roles: dict[UserId, list[Role]], user_id: UserId, role: Role) -> None:
    """Grant a role to a user."""
    # Roles stay in grant order because the first one is the default.
    roles.setdefault(user_id, []).append(role)
