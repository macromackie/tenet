from fastapi import APIRouter

router = APIRouter(prefix="/users")


@router.get("/")
def list_users() -> list[str]:
    """All users."""
    return []


@router.get("/{user_id}")
def read_user(user_id: str) -> str:
    """One user."""
    return user_id


@router.get("/me")
def read_me() -> str:
    """The caller."""
    return "me"


@router.get("/active")
def active_users() -> list[str]:
    """Users seen today."""
    return []
