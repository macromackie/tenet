from typing import Protocol


class Mailer(Protocol):
    def send(self, *, to: str, body: str) -> None: ...
