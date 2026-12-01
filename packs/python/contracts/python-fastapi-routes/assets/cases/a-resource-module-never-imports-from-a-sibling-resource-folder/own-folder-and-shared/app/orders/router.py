from fastapi import APIRouter

from app.orders import service
from app.orders.queries import list_orders
from .schemas import OrderOut

router = APIRouter()
