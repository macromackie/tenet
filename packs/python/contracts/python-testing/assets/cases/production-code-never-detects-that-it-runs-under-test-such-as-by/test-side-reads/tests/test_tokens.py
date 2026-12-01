from app.tokens import issue_token


def test_token_names_the_user_and_time() -> None:
    assert issue_token(user_id="u1", now=lambda: 100.0) == "u1:100"
