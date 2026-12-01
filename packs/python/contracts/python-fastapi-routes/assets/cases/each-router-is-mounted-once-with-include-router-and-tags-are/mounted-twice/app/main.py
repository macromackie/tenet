from fastapi import FastAPI

from app.items.router import router as items_router

app = FastAPI()
app.include_router(items_router, prefix="/items")
app.include_router(items_router, prefix="/v1/items")
