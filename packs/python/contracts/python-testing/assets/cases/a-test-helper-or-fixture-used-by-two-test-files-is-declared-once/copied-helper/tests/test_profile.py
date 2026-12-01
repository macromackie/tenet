from app.users import User


def make_user(*, name: str = "ada") -> User:
    return User(name=name, is_active=True)


def test_profile_shows_the_name() -> None:
    assert make_user(name="grace").name == "grace"
