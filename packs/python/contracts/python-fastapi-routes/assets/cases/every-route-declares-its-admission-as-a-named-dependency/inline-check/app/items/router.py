from fastapi import APIRouter, HTTPException, Request

router = APIRouter()


@router.delete("/{item_id}")
def delete_item(item_id: int, request: Request) -> None:
    """Remove an item."""
    if request.state.user != "root":
        raise HTTPException(status_code=403)
