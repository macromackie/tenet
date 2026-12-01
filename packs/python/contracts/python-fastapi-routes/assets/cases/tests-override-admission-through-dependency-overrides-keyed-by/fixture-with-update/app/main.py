from fastapi import Depends, FastAPI

from app import admission

app = FastAPI()


@app.get("/me")
def me(user: str = Depends(admission.require_user)) -> str:
    """The caller."""
    return user
