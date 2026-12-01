"""Roles by user."""


def add_role(*, roles, user_id, role) -> None:
    """Grant a role to a user."""
    # roles is a dict of user id to list of roles.
    roles.setdefault(user_id, []).append(role)
