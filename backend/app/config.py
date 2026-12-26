"""Application settings, loaded from environment variables or backend/.env.

Required secrets have no default, so the app fails at startup with a
clear pydantic validation error if they're missing.
"""
from functools import lru_cache
from pathlib import Path

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent.parent
REPO_DIR = BACKEND_DIR.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=BACKEND_DIR / ".env", extra="ignore")

    # Required
    database_url: str = Field(..., description="postgresql+psycopg://user:pass@host:5432/db")
    jwt_secret_key: str = Field(..., min_length=32)

    # Connection pool (keep small for hosted poolers such as Supabase's session pooler)
    db_pool_size: int = 5
    db_max_overflow: int = 5

    jwt_algorithm: str = "HS256"
    access_token_expire_minutes: int = 120
    eval_token_expire_minutes: int = 24 * 60

    # LLM
    openai_api_key: str = ""
    openai_model: str = "gpt-4.1-mini"
    llm_input_price_per_1m: float | None = None
    llm_output_price_per_1m: float | None = None
    llm_timeout_seconds: float = 60
    agent_max_tool_iterations: int = 8

    # URLs
    mcp_server_url: str = "http://localhost:8000/mcp"
    public_base_url: str = "http://localhost:8000"
    frontend_url: str = "http://localhost:5173"

    # One-time login codes (email). Without SMTP settings the app runs in demo mode and shows the code on screen.
    # Email codes: second step after the password at login, and email verification at signup.
    email_verification: bool = True
    # Demo account for evaluators (seeded). Its login code is always shown on screen, since nobody owns its inbox.
    demo_email: str = "demo@twiggy.app"
    demo_password: str = "TwiggyDemo@2026"
    otp_ttl_seconds: int = 300
    otp_max_attempts: int = 5
    otp_demo_mode: bool = True
    smtp_host: str | None = None
    smtp_port: int = 587
    smtp_user: str | None = None
    smtp_password: str | None = None
    smtp_from: str | None = None

    # Business rules
    confirmation_ttl_seconds: int = 300
    high_value_order_threshold: int = 2000
    delivery_speed_kmph: float = 20
    road_distance_factor: float = 1.2
    delivery_fee: int = 30
    # Free delivery for everyone above this subtotal. Off by default so plain users (and the organisers'
    # eval users) pay exactly the documented fee; set e.g. FREE_DELIVERY_THRESHOLD=499 to turn it on.
    free_delivery_threshold: int | None = None
    # Twiggy One members get free delivery above this subtotal.
    member_free_delivery_threshold: int = 149
    max_item_quantity: int = 20
    enable_eval_endpoint: bool = True
    order_simulation_speed: float = 20

    @field_validator("llm_input_price_per_1m", "llm_output_price_per_1m", mode="before")
    @classmethod
    def _empty_to_none(cls, value):
        return None if value in ("", None) else value

    @property
    def psycopg_url(self) -> str:
        """Plain libpq URL (no SQLAlchemy driver suffix), used by the LangGraph checkpointer."""
        return self.database_url.replace("postgresql+psycopg://", "postgresql://")

    @property
    def llm_enabled(self) -> bool:
        return bool(self.openai_api_key)


@lru_cache
def get_settings() -> Settings:
    return Settings()
