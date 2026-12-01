import secrets


def new_reset_token() -> str:
    """Return an unguessable password-reset token."""
    return secrets.token_urlsafe(32)
