from fastapi import Depends, FastAPI

from app.admission import require_user

app = FastAPI()


@app.get("/me")
def me(user: str = Depends(require_user)) -> str:
    """The caller."""
    return user
