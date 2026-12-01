from app.mail import SmtpMailer


def welcome(*, address: str) -> None:
    """Greet a new user."""
    SmtpMailer().send(to=address, body="Welcome")
