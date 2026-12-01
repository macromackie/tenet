from dataclasses import dataclass
from typing import Protocol


@dataclass(frozen=True)
class ChargeRequest:
    cents: int
    currency: str


class Payments(Protocol):
    def charge(self, *, request: ChargeRequest) -> str: ...


class HttpPayments:
    def __init__(self, *, base_url: str, api_key: str) -> None:
        self.base_url = base_url
        self.api_key = api_key

    def charge(self, *, request: ChargeRequest) -> str:
        return f"POST {self.base_url}/charges {request.cents} {request.currency}"
