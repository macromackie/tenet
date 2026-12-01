from fastapi import APIRouter

router = APIRouter(prefix="/items")


@router.get("/export")
def export_items() -> str:
    """All items as CSV."""
    return "id,name"


@router.get("/{item_id}")
def read_item(item_id: str) -> str:
    """One item."""
    return item_id
