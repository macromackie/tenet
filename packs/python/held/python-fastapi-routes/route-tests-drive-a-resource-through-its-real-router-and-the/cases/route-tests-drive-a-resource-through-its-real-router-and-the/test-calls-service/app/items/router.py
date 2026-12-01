from fastapi import APIRouter

from app.items import service

router = APIRouter()


@router.get("/{item_id}")
def read_item(item_id: int) -> dict[str, int]:
    """One item."""
    return service.get_item(item_id=item_id)
