"""Typed MCP output schemas. FastMCP publishes these as each tool's `outputSchema`
and validates every result against them."""
from pydantic import BaseModel


class RestaurantInfo(BaseModel):
    restaurant_id: str
    name: str
    city: str
    cuisine: str
    rating: float
    is_open: bool
    open_hours: str
    price_band: int
    distance_km: float | None = None


class DishInfo(BaseModel):
    dish_id: str
    restaurant_id: str
    name: str
    veg_type: str
    jain_friendly: bool
    spice_level: int
    allergens: list[str]
    price: int
    prep_minutes: int
    rating: float
    eta_minutes: int
    eligible: bool | None = None
    ineligible_reasons: list[str] | None = None


class SearchResultRestaurant(RestaurantInfo):
    delivers_to_user: bool = True  # False when the restaurant is in another city (its dishes can't be added)
    matching_dish_count: int
    min_eta_minutes: int
    matching_dishes: list[DishInfo]


class AppliedConstraints(BaseModel):
    diet: str
    excluded_allergens: list[str]
    max_cart_total: int | None = None


class SearchOutput(BaseModel):
    city: str
    applied_constraints: AppliedConstraints
    query_match: str
    total_restaurants: int
    excluded_dishes_for_safety: int
    restaurants: list[SearchResultRestaurant]
    note: str


class MenuOutput(BaseModel):
    restaurant: RestaurantInfo
    applied_constraints: AppliedConstraints
    dishes: list[DishInfo]
    hidden_ineligible_dishes: int
    accepting_orders: bool
    note: str


class CartLine(BaseModel):
    dish_id: str
    name: str
    quantity: int
    unit_price: int
    line_total: int
    veg_type: str
    spice_level: int
    allergens: list[str]


class CartConstraints(BaseModel):
    diet: str
    excluded_allergens: list[str]
    max_cart_total: int | None
    default_budget: int


class CartValidation(BaseModel):
    ok: bool
    problems: list[str]


class CartOutput(BaseModel):
    cart_id: str
    cart_version: int
    restaurant: RestaurantInfo | None
    items: list[CartLine]
    item_count: int
    subtotal: int
    delivery_fee: int
    total_amount: int
    discount: int = 0
    coupon_code: str | None = None
    eta_minutes: int | None
    constraints: CartConstraints
    validation: CartValidation
    budget_warnings: list[str]


class PreviewOutput(BaseModel):
    confirmation_id: str
    expires_at: str
    expires_in_seconds: int
    restaurant: RestaurantInfo | None
    items: list[CartLine]
    subtotal: int
    delivery_fee: int
    total_amount: int
    discount: int = 0
    coupon_code: str | None = None
    eta_minutes: int | None
    delivery_address: str
    requires_high_value_confirmation: bool
    exceeds_default_budget: bool
    required_acknowledgements: list[str]
    budget_warnings: list[str]
    instruction: str


class OrderLine(BaseModel):
    dish_id: str
    name: str
    quantity: int
    unit_price: int


class TimelineEvent(BaseModel):
    status: str
    at: str


class OrderOutput(BaseModel):
    order_id: str
    status: str
    restaurant: RestaurantInfo
    items: list[OrderLine]
    subtotal: int
    delivery_fee: int
    total_amount: int
    discount_amount: int = 0
    coupon_code: str | None = None
    estimated_delivery_minutes: int
    remaining_minutes: int
    delivery_address: str
    placed_at: str
    cancellable: bool
    timeline: list[TimelineEvent]
    simulated: bool
    placed: bool | None = None
    cancelled: bool | None = None
