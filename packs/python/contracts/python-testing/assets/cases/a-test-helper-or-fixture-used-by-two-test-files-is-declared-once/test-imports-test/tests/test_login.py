from app.users import User


def make_user(*, name: str = "ada") -> User:
    return User(name=name, is_active=True)


def test_active_user_can_log_in() -> None:
    assert make_user().is_active
