from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from app.mail import Mailer, SmtpConfig


def welcome(*, mailer: "Mailer", address: str, config: "SmtpConfig") -> None:
    """Greet a new user."""
    mailer.send(to=address, body=f"Welcome from {config.host}")
