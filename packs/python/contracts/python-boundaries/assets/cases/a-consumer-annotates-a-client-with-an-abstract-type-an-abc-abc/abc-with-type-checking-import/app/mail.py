from abc import ABC, abstractmethod
from dataclasses import dataclass


@dataclass(frozen=True)
class SmtpConfig:
    host: str


class Mailer(ABC):
    @abstractmethod
    def send(self, *, to: str, body: str) -> None: ...


class SmtpMailer(Mailer):
    def __init__(self, *, config: SmtpConfig) -> None:
        self.config = config

    def send(self, *, to: str, body: str) -> None:
        print(f"smtp {self.config.host}: {to} {body}")
