from fastapi import FastAPI

from app.accounts import AccountService, Signup

app = FastAPI()
accounts = AccountService()


@app.post("/signup")
def signup(body: Signup) -> str:
    """Entry point: FastAPI validates the body against Signup."""
    return accounts.register(signup=body)
