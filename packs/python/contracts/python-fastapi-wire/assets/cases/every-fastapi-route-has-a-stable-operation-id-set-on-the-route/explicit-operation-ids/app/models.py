from pydantic import BaseModel, ConfigDict


class OrderOut(BaseModel):
    id: str
    total_cents: int


class NewOrder(BaseModel):
    model_config = ConfigDict(extra="forbid")

    total_cents: int
