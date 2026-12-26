"""Structured domain errors shared by REST, MCP and the agent.

Services raise TwiggyError. REST maps it to an HTTP status with a JSON body,
and MCP returns it as a structured tool error.
"""
from typing import Any

# code -> HTTP status
ERROR_STATUS: dict[str, int] = {
    "ALLERGEN_CONFLICT": 422,
    "DIET_VIOLATION": 422,
    "BUDGET_EXCEEDED": 422,
    "RESTAURANT_CLOSED": 409,
    "RESTAURANT_NOT_FOUND": 404,
    "DISH_NOT_FOUND": 404,
    "INVALID_QUANTITY": 422,
    "ITEM_NOT_IN_CART": 404,
    "CART_RESTAURANT_CONFLICT": 409,
    "EMPTY_CART": 409,
    "ADDRESS_REQUIRED": 409,
    "COUPON_INVALID": 404,
    "COUPON_NOT_APPLICABLE": 422,
    "MEMBERSHIP_PLAN_INVALID": 422,
    "GROUP_NOT_FOUND": 404,
    "CART_LIMIT": 409,
    "NOT_FOUND": 404,
    "OUT_OF_AREA": 422,
    "OUT_OF_DELIVERY_AREA": 409,
    "GROUP_LOCKED": 409,
    "FORBIDDEN": 403,
    "ADDRESS_NOT_FOUND": 404,
    "RATING_NOT_ALLOWED": 409,
    "CONFIRMATION_REQUIRED": 400,
    "CONFIRMATION_INVALID": 404,
    "CONFIRMATION_EXPIRED": 410,
    "CONFIRMATION_ALREADY_USED": 409,
    "CART_CHANGED": 409,
    "PROFILE_CHANGED": 409,
    "HIGH_VALUE_CONFIRMATION_REQUIRED": 428,
    "BUDGET_CONFIRMATION_REQUIRED": 428,
    "ORDER_NOT_FOUND": 404,
    "CANCELLATION_NOT_ALLOWED": 409,
    "EMAIL_TAKEN": 409,
    "INVALID_CREDENTIALS": 401,
    "OTP_INVALID": 401,
    "OTP_EXPIRED": 401,
    "OTP_LOCKED": 429,
    "OTP_SEND_FAILED": 503,
    "UNAUTHORIZED": 401,
    "VALIDATION_ERROR": 422,
    "RATE_LIMITED": 429,
    "CONVERSATION_NOT_FOUND": 404,
    "LLM_UNAVAILABLE": 503,
}


class TwiggyError(Exception):
    def __init__(self, code: str, message: str, details: dict[str, Any] | None = None):
        super().__init__(message)
        self.code = code
        self.message = message
        self.details = details or {}

    @property
    def http_status(self) -> int:
        return ERROR_STATUS.get(self.code, 400)

    def to_dict(self) -> dict[str, Any]:
        return {"ok": False, "error": {"code": self.code, "message": self.message, "details": self.details}}
