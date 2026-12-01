from fastapi import FastAPI

from app.items.router import router as items_router
from app.orders.router import router as orders_router

app = FastAPI()
app.include_router(items_router, prefix="/items", tags=["items"])
app.include_router(orders_router, prefix="/orders", tags=["orders"])
