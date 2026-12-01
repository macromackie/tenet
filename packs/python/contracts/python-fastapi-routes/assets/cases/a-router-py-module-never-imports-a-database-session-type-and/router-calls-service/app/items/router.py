from fastapi import APIRouter

from app.items import service
from app.items.schemas import ItemOut

router = APIRouter()


@router.get("/{item_id}")
def read_item(item_id: int) -> ItemOut:
    """One item."""
    return service.get_item(item_id=item_id)
