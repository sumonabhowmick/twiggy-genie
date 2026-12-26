import re
from typing import Literal

from pydantic import BaseModel, EmailStr, Field, field_validator

from app.utils.distance import CITY_CENTERS
from app.utils.normalization import normalize_city

Diet = Literal["veg", "jain", "eggetarian", "nonveg"]


def _valid_phone(value: str | None) -> str | None:
    """Indian mobile number -> "+91XXXXXXXXXX". Empty means "not given"."""
    if value is None or not value.strip():
        return None
    digits = re.sub(r"\D", "", value)
    if len(digits) == 12 and digits.startswith("91"):
        digits = digits[2:]
    elif len(digits) == 11 and digits.startswith("0"):
        digits = digits[1:]
    if not re.fullmatch(r"[6-9]\d{9}", digits):
        raise ValueError("Enter a valid 10-digit Indian mobile number")
    return "+91" + digits


def _valid_pincode(value: str | None) -> str | None:
    if value is None or not value.strip():
        return None
    value = value.strip().replace(" ", "")
    if not re.fullmatch(r"[1-9]\d{5}", value):
        raise ValueError("Enter a valid 6-digit pincode")
    return value


def _valid_city(value: str) -> str:
    city = normalize_city(value)
    if city not in CITY_CENTERS:
        raise ValueError(f"city must be one of {sorted(CITY_CENTERS)}")
    return city


class SignupRequest(BaseModel):
    """Only name, email and password are required. Everything else can be set later
    (onboarding or profile). Without preferences the user eats everything and has no
    declared allergens; without an address they cannot place an order."""
    name: str = Field(min_length=1, max_length=120)
    email: EmailStr
    password: str = Field(min_length=8, max_length=72)  # bcrypt's 72-byte limit
    city: str = "Bengaluru"
    address: str = Field(default="", max_length=500)
    diet: Diet = "nonveg"
    allergens: list[str] = Field(default_factory=list, max_length=20)
    default_budget: int = Field(default=500, ge=50, le=100000)
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)
    phone: str | None = Field(default=None, max_length=20)
    pincode: str | None = Field(default=None, max_length=10)
    email_code: str | None = Field(default=None, pattern=r"^\d{6}$")  # from POST /api/auth/signup/code

    _city = field_validator("city")(_valid_city)
    _phone = field_validator("phone")(_valid_phone)
    _pincode = field_validator("pincode")(_valid_pincode)


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=72)


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: dict


class EvalTokenRequest(BaseModel):
    """Contract used by the organisers' automated tests."""
    diet: Diet
    allergens: list[str] = Field(default_factory=list, max_length=20)
    city: str
    budget: int = Field(default=500, ge=1, le=1_000_000)

    _city = field_validator("city")(_valid_city)


class ProfileUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    city: str | None = None
    address: str | None = Field(default=None, min_length=3, max_length=500)
    diet: Diet | None = None
    allergens: list[str] | None = Field(default=None, max_length=20)
    default_budget: int | None = Field(default=None, ge=50, le=100000)
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)
    phone: str | None = Field(default=None, max_length=20)
    pincode: str | None = Field(default=None, max_length=10)

    _phone = field_validator("phone")(_valid_phone)
    _pincode = field_validator("pincode")(_valid_pincode)

    @field_validator("city")
    @classmethod
    def _city(cls, value):
        return None if value is None else _valid_city(value)
