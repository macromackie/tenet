from pydantic import BaseModel, SecretStr


class Settings(BaseModel):
    api_token: SecretStr


class Remote:
    def __init__(self, *, token: str) -> None:
        self.token = token


def open_remote(*, token: str) -> Remote:
    """Open the connection with a plain token."""
    return Remote(token=token)


def connect(*, settings: Settings) -> Remote:
    """Open the connection."""
    token = settings.api_token.get_secret_value()
    return open_remote(token=token)
