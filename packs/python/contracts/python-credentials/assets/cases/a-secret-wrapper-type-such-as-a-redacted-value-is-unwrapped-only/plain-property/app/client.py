from pydantic import BaseModel, SecretStr


class Settings(BaseModel):
    api_token: SecretStr

    @property
    def token(self) -> str:
        return self.api_token.get_secret_value()


class Remote:
    def __init__(self, *, token: str) -> None:
        self.token = token


def connect(*, settings: Settings) -> Remote:
    """Open the connection."""
    return Remote(token=settings.token)
