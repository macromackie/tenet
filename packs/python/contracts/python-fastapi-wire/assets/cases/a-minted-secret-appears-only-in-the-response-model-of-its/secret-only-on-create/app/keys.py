import secrets

from fastapi import APIRouter
from pydantic import BaseModel

router = APIRouter()


class KeyOut(BaseModel):
    id: str
    label: str


class KeyCreated(BaseModel):
    id: str
    label: str
    secret: str


@router.post("/keys", operation_id="create_key")
def create_key(label: str) -> KeyCreated:
    return KeyCreated(id="k1", label=label, secret=secrets.token_urlsafe(32))


@router.get("/keys", operation_id="list_keys")
def list_keys() -> list[KeyOut]:
    return [KeyOut(id="k1", label="ci")]
