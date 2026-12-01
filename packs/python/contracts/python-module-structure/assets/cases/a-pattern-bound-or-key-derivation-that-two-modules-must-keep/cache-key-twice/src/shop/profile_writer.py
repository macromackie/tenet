"""Write profiles."""


def store_profile(*, cache: dict[str, str], user_id: int, text: str) -> None:
    """Store the profile text of a user."""
    cache[f"user:{user_id}:profile"] = text
