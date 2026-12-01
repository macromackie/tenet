import re


def is_admin_token(*, token_id: str) -> bool:
    """Admin tokens have ids that start with adm_."""
    return token_id.startswith("adm_")


def owner_of(*, token_id: str) -> str:
    """The user a token belongs to, from an id such as tok_u17_9a."""
    match = re.match(r"tok_(?P<owner>u\d+)_", token_id)
    return match.group("owner")
