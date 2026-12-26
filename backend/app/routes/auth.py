from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import User
from app.routes.deps import current_user
from app.schemas.auth import LoginRequest, SignupRequest, TokenResponse
from app.security.rate_limit import limiter
from pydantic import BaseModel, EmailStr, Field

from app.config import get_settings
from app.security.jwt import create_access_token
from app.services import auth_service, otp_service

router = APIRouter(prefix="/api/auth", tags=["auth"])


class EmailOnly(BaseModel):
    email: EmailStr


class LoginVerify(BaseModel):
    challenge_id: str = Field(min_length=1, max_length=64)
    code: str = Field(pattern=r"^\d{6}$")


@router.post("/signup/code", dependencies=[Depends(limiter("otp", 5))])
def signup_code(body: EmailOnly, db: Session = Depends(get_db)):
    """Step 1 of signup: email a 6-digit code to prove the address belongs to the person signing up."""
    return otp_service.start_signup(db, body.email)


@router.post("/signup", response_model=TokenResponse, status_code=201,
             dependencies=[Depends(limiter("auth", 20))])
def signup(body: SignupRequest, db: Session = Depends(get_db)):
    data = body.model_dump()
    code = data.pop("email_code")
    data["budget_set"] = "default_budget" in body.model_fields_set
    if get_settings().email_verification:
        otp_service.verify_signup(db, body.email, code)
    user, token = auth_service.signup(db, **data)
    return TokenResponse(access_token=token, user=auth_service.profile_view(user))


@router.post("/login", dependencies=[Depends(limiter("auth", 20))])
def login(body: LoginRequest, db: Session = Depends(get_db)):
    """Password first. With email verification on (default), a correct password returns an OTP challenge
    instead of a token; POST /api/auth/login/verify with the emailed code finishes the login."""
    user = auth_service.check_password(db, body.email, body.password)
    if get_settings().email_verification:
        return otp_service.start_login(db, user)
    return TokenResponse(access_token=create_access_token(user.id), user=auth_service.profile_view(user))


@router.post("/login/verify", response_model=TokenResponse, dependencies=[Depends(limiter("auth", 20))])
def login_verify(body: LoginVerify, db: Session = Depends(get_db)):
    user = otp_service.finish_login(db, body.challenge_id, body.code)
    return TokenResponse(access_token=create_access_token(user.id), user=auth_service.profile_view(user))


class ResetRequest(BaseModel):
    email: EmailStr
    code: str = Field(pattern=r"^\d{6}$")
    new_password: str = Field(min_length=8, max_length=72)


@router.post("/password/forgot", dependencies=[Depends(limiter("otp", 5))])
def password_forgot(body: EmailOnly, db: Session = Depends(get_db)):
    """Email a 6-digit code to reset the password (same reply whether or not the account exists)."""
    return otp_service.start_reset(db, body.email)


@router.post("/password/reset", response_model=TokenResponse, dependencies=[Depends(limiter("auth", 20))])
def password_reset(body: ResetRequest, db: Session = Depends(get_db)):
    """Set a new password with the emailed code. The code proves the email, so the user is logged in."""
    user = otp_service.finish_reset(db, body.email, body.code)
    auth_service.set_password(db, user, body.new_password)
    return TokenResponse(access_token=create_access_token(user.id), user=auth_service.profile_view(user))


@router.get("/me")
def me(user: User = Depends(current_user)):
    return auth_service.profile_view(user)


@router.post("/logout")
def logout(user: User = Depends(current_user)):
    # Tokens are stateless JWTs; the client discards its token. (Short expiry limits exposure.)
    return {"ok": True}
