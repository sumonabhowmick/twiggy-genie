from typing import Literal

from pydantic import BaseModel, Field


class CartItemRequest(BaseModel):
    dish_id: str = Field(min_length=2, max_length=8)
    quantity: int = Field(default=1, ge=0, le=100)  # upper bound enforced by MAX_ITEM_QUANTITY
    operation: Literal["add", "set", "remove"] = "add"
    replace_dish_id: str | None = None
    replace_cart: bool = False


class CartQuantityUpdate(BaseModel):
    quantity: int = Field(ge=0, le=100)
