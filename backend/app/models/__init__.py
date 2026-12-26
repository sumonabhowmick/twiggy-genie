"""Import every model so Base.metadata is complete (Alembic autogenerate relies on this)."""
from app.models.cart import Cart, CartItem
from app.models.confirmation import OrderConfirmation
from app.models.conversation import ChatMessage, Conversation
from app.models.dish import Dish
from app.models.extras import Favourite, GroupContribution, GroupOrder, LoginOtp, OrderRating, SavedAddress, SupportTicket
from app.models.order import CANCELLED, ORDER_STAGES, Order, OrderEvent, OrderItem
from app.models.restaurant import Restaurant
from app.models.user import DIETS, User

__all__ = [
    "User", "DIETS", "Restaurant", "Dish", "Cart", "CartItem", "Order", "OrderItem",
    "OrderEvent", "ORDER_STAGES", "CANCELLED", "OrderConfirmation", "Conversation", "ChatMessage",
    "Favourite", "SavedAddress", "OrderRating", "GroupOrder", "GroupContribution", "SupportTicket", "LoginOtp",
]
