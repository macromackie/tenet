from unittest.mock import patch

from app.signup import welcome


@patch("app.signup.SmtpMailer")
def test_welcome_sends_mail(mailer_class) -> None:
    welcome(address="a@example.test")
    mailer_class.return_value.send.assert_called_once()
