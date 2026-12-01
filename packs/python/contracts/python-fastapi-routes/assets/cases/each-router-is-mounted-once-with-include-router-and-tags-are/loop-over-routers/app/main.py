from fastapi import FastAPI

from app.items.router import router as items_router
from app.orders.router import router as orders_router

MOUNTS = {"/items": items_router, "/orders": orders_router}

app = FastAPI()
for prefix, child in MOUNTS.items():
    app.include_router(child, prefix=prefix, tags=[prefix.strip("/")])
