from pydantic import BaseModel, Field


class PlaceOrderRequest(BaseModel):
    confirmation_id: str = Field(min_length=1, max_length=64)
    high_value_acknowledged: bool = False
    budget_acknowledged: bool = False


class CancelOrderRequest(BaseModel):
    reason: str | None = Field(default=None, max_length=300)
