import secrets

from fastapi import APIRouter
from pydantic import BaseModel

router = APIRouter()


class KeyOut(BaseModel):
    id: str
    label: str


class KeyCreated(KeyOut):
    secret: str


@router.post("/keys", operation_id="create_key")
def create_key(label: str) -> KeyCreated:
    return KeyCreated(id="k1", label=label, secret=secrets.token_urlsafe(32))


@router.get("/keys/{key_id}", operation_id="read_key")
def read_key(key_id: str) -> KeyOut:
    return KeyOut(id=key_id, label="ci")
