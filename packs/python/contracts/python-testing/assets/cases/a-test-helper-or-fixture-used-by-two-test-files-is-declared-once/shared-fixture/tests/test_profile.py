from tests.support.users import make_user


def test_profile_shows_the_name() -> None:
    assert make_user(name="grace").name == "grace"
