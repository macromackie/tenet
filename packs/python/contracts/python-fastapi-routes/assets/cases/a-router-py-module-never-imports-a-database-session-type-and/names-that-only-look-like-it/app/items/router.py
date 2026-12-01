from fastapi import APIRouter, Header

from app.auth import SessionToken
from app.items import service
from app.items.schemas import ItemIn, ItemOut

router = APIRouter()


@router.put("/{item_id}")
def update(item_id: int, body: ItemIn, token: SessionToken = Header()) -> ItemOut:
    """Replace an item."""
    return service.update(item_id=item_id, body=body, token=token)


@router.delete("/{item_id}")
def delete(item_id: int, token: SessionToken = Header()) -> None:
    """Remove an item; the select button of the UI calls the same route."""
    service.delete(item_id=item_id, token=token)
