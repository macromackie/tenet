from app.users import User


def make_user(*, name: str = "ada") -> User:
    return User(name=name, is_active=True)
