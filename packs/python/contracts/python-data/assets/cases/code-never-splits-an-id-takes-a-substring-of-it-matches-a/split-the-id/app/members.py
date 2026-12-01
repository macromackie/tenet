def org_of(*, user_id: str) -> str:
    """The organization of a user, such as acme-4821."""
    return user_id.split("-")[0]
