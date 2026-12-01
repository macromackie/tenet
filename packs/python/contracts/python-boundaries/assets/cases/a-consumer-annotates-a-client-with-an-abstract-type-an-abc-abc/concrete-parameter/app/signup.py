from app.mail import SmtpMailer


def welcome(*, mailer: SmtpMailer, address: str) -> None:
    """Greet a new user."""
    mailer.send(to=address, body="Welcome")
