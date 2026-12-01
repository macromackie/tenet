from fastapi import FastAPI
from fastapi.routing import APIRoute

from app.orders import router


def route_name(route: APIRoute) -> str:
    return route.name


app = FastAPI()
app.include_router(router, generate_unique_id_function=route_name)
