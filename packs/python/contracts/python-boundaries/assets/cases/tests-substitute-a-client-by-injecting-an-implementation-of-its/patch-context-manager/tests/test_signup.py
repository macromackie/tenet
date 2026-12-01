from unittest import mock

from app import signup


def test_welcome_sends_mail() -> None:
    with mock.patch.object(signup, "send_email") as sender:
        signup.welcome(address="a@example.test")
    sender.assert_called_once_with(to="a@example.test", body="Welcome")
