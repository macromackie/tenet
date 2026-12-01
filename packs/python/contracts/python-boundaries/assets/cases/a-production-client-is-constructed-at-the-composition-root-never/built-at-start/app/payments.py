from typing import Protocol


class Payments(Protocol):
    def charge(self, *, cents: int) -> str: ...


class HttpPayments:
    def __init__(self, *, base_url: str, api_key: str) -> None:
        self.base_url = base_url
        self.api_key = api_key

    def charge(self, *, cents: int) -> str:
        return f"POST {self.base_url}/charges {cents}"
