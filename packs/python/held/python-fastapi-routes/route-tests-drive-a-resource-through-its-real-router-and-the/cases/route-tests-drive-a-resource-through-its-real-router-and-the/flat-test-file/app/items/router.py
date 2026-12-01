from fastapi import APIRouter

router = APIRouter()


@router.get("/{item_id}")
def read_item(item_id: int) -> dict[str, int]:
    """One item."""
    return {"id": item_id}
