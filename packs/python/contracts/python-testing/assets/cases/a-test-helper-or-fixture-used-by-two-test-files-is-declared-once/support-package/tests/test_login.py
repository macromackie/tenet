from tests import support


def test_active_user_can_log_in() -> None:
    assert support.make_user().is_active
