"""Read profiles."""


def load_profile(*, cache: dict[str, str], user_id: int) -> str:
    """Return the stored profile text of a user."""
    return cache[f"user:{user_id}:profile"]
