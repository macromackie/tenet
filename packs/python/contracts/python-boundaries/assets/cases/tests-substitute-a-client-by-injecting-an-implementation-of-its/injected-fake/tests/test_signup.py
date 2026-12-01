from app.signup import welcome


class FakeMailer:
    def __init__(self) -> None:
        self.sent: list[tuple[str, str]] = []

    def send(self, *, to: str, body: str) -> None:
        self.sent.append((to, body))


def test_welcome_sends_mail() -> None:
    mailer = FakeMailer()
    welcome(mailer=mailer, address="a@example.test")
    assert mailer.sent == [("a@example.test", "Welcome")]
