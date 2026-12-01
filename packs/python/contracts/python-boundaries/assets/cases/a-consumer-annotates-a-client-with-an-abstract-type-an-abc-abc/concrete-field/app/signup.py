from dataclasses import dataclass

from app.mail import SmtpMailer


@dataclass
class Signup:
    mailer: SmtpMailer

    def welcome(self, *, address: str) -> None:
        """Greet a new user."""
        self.mailer.send(to=address, body="Welcome")
