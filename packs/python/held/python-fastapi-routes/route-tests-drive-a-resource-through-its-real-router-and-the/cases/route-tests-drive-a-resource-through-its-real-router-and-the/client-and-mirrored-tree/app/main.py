from fastapi import FastAPI

from app.items.router import router

app = FastAPI()
app.include_router(router, prefix="/items")
