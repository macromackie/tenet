from app.mail import Mailer


def welcome(*, mailer: Mailer, address: str) -> None:
    """Greet a new user."""
    mailer.send(to=address, body="Welcome")
