def send_email(*, to: str, body: str) -> None:
    print(f"smtp {to} {body}")


def welcome(*, address: str) -> None:
    """Greet a new user."""
    send_email(to=address, body="Welcome")
