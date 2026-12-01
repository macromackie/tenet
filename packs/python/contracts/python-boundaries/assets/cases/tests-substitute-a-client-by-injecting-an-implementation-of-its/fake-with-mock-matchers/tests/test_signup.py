from unittest.mock import ANY

from app.signup import welcome


class RecordingMailer:
    def __init__(self) -> None:
        self.calls: list[tuple[str, str]] = []

    def send(self, *, to: str, body: str) -> None:
        self.calls.append((to, body))


def test_welcome_sends_mail() -> None:
    recorder = RecordingMailer()
    welcome(mailer=recorder, address="a@example.test")
    assert recorder.calls == [("a@example.test", ANY)]
