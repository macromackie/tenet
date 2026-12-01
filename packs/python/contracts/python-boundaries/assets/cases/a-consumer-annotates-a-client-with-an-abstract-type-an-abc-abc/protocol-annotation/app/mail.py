from typing import Protocol


class Mailer(Protocol):
    def send(self, *, to: str, body: str) -> None: ...


class SmtpMailer:
    def __init__(self, *, host: str) -> None:
        self.host = host

    def send(self, *, to: str, body: str) -> None:
        print(f"smtp {self.host}: {to} {body}")
