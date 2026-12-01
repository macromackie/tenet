import httpx
from pydantic import BaseModel, SecretStr


class Settings(BaseModel):
    api_token: SecretStr


def list_invoices(*, settings: Settings) -> list[dict[str, object]]:
    """List the invoices of the account."""
    response = httpx.get(
        "https://billing.example.com/invoices",
        headers={"Authorization": f"Bearer {settings.api_token.get_secret_value()}"},
        timeout=10,
    )
    response.raise_for_status()
    return response.json()
