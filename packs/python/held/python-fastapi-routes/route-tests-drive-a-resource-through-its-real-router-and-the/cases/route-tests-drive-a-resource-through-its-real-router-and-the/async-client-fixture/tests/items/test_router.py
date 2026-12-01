import httpx
import pytest


@pytest.mark.anyio
async def test_read_item(client: httpx.AsyncClient) -> None:
    """The route answers with the item."""
    response = await client.get("/items/3")
    assert response.status_code == 200
    assert response.json() == {"id": 3}
