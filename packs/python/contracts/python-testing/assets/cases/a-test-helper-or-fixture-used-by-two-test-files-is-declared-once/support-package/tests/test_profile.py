from tests import support


def test_profile_shows_the_name() -> None:
    assert support.make_user(name="grace").name == "grace"
