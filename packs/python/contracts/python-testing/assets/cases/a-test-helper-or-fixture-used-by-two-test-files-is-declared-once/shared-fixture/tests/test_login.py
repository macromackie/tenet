from tests.support.users import make_user


def test_active_user_can_log_in() -> None:
    assert make_user().is_active
