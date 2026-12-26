"""Emailed one-time codes: login 2FA (password + code) and email verification at signup.

- 6-digit codes from a CSPRNG, stored only as an HMAC (keyed with the JWT secret), valid OTP_TTL_SECONDS,
  usable once, at most OTP_MAX_ATTEMPTS wrong tries; a new code voids older ones for the same email and purpose.
- Login: a code is issued only after the password is correct, and is bound to that attempt (challenge id), so
  the code alone never logs anyone in.
- Signup: the code proves the person owns the email before the account is created.
- Delivery: SMTP when configured. Otherwise demo mode returns the code to the client, clearly labelled.
"""
import hashlib
import hmac
import logging
import secrets
import smtplib
import uuid
from datetime import timedelta
from email.message import EmailMessage

from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models import LoginOtp, User
from app.models.common import utcnow
from app.services.errors import TwiggyError

log = logging.getLogger(__name__)


def _hash(code: str) -> str:
    return hmac.new(get_settings().jwt_secret_key.encode(), code.encode(), hashlib.sha256).hexdigest()


def _mask(email: str) -> str:
    name, _, domain = email.partition("@")
    return f"{name[:2] if len(name) > 3 else name[:1]}****@{domain}"


def _send_email(to: str, code: str, purpose: str) -> bool:
    s = get_settings()
    if not (s.smtp_host and s.smtp_from):
        return False
    what = {"login": "login", "signup": "sign-up verification", "reset": "password reset"}.get(purpose, purpose)
    msg = EmailMessage()
    msg["Subject"] = f"{code} is your Twiggy {what} code"
    msg["From"], msg["To"] = s.smtp_from, to
    msg.set_content(f"Your Twiggy {what} code is {code}. It expires in {s.otp_ttl_seconds // 60} minutes.\n"
                    "If you didn't ask for it, you can ignore this email.")
    try:
        with smtplib.SMTP(s.smtp_host, s.smtp_port, timeout=10) as smtp:
            smtp.starttls()
            if s.smtp_user:
                smtp.login(s.smtp_user, s.smtp_password or "")
            smtp.send_message(msg)
        return True
    except Exception as exc:
        log.warning("OTP email failed: %s", exc)
        return False


# Reserved by RFC 2606 / 6761: these domains can never receive email or belong to a real person, so a code sent there
# is lost. Testers often use them (e.g. testuser@example.com); for them the code is shown on screen instead.
_RESERVED_DOMAINS = ("example.com", "example.org", "example.net")
_RESERVED_SUFFIXES = (".test", ".example", ".invalid", ".localhost")


def is_reserved_test_email(email: str) -> bool:
    domain = email.rsplit("@", 1)[-1].lower()
    subdomain_of_reserved = domain.endswith(tuple("." + d for d in _RESERVED_DOMAINS))
    return (domain in _RESERVED_DOMAINS or subdomain_of_reserved or domain.endswith(_RESERVED_SUFFIXES)
            or domain in {x.lstrip(".") for x in _RESERVED_SUFFIXES})


def _issue(db: Session, *, purpose: str, email: str, user_id: uuid.UUID | None) -> dict:
    s = get_settings()
    now = utcnow()
    db.execute(update(LoginOtp).where(LoginOtp.email == email, LoginOtp.purpose == purpose,
                                      LoginOtp.consumed_at.is_(None)).values(consumed_at=now))
    code = f"{secrets.randbelow(1_000_000):06d}"
    row = LoginOtp(user_id=user_id, email=email, purpose=purpose, code_hash=_hash(code),
                   expires_at=now + timedelta(seconds=s.otp_ttl_seconds))
    db.add(row)
    db.commit()
    out = {"otp_required": True, "challenge_id": str(row.id), "email_hint": _mask(email),
           "message": f"We've sent a 6-digit code to {_mask(email)}. It's valid for {s.otp_ttl_seconds // 60} minutes.",
           "demo": False}
    if email == s.demo_email.lower():
        out["demo"], out["demo_code"] = True, code  # documented demo account: no real inbox
        out["message"] = "Demo account: the code is shown below (no email is sent)."
        return out
    if is_reserved_test_email(email):
        out["demo"], out["demo_code"] = True, code  # reserved test domain: email could never arrive
        out["message"] = "Test email address: it can't receive email, so the code is shown below."
        return out
    if not _send_email(email, code, purpose):
        if not s.otp_demo_mode:
            raise TwiggyError("OTP_SEND_FAILED", "We couldn't send the code right now. Please try again.")
        out["demo"], out["demo_code"] = True, code  # demo only: no email server configured
    return out


def _check(db: Session, otp: LoginOtp | None, code: str) -> None:
    s = get_settings()
    if otp is None or otp.consumed_at is not None:
        raise TwiggyError("OTP_INVALID", "That code is wrong or has been used. Request a new one.")
    now = utcnow()
    if otp.expires_at <= now:
        otp.consumed_at = now
        db.commit()
        raise TwiggyError("OTP_EXPIRED", "That code has expired. Request a new one.")
    if otp.attempts >= s.otp_max_attempts:
        raise TwiggyError("OTP_LOCKED", "Too many wrong tries. Request a new code.")
    if not hmac.compare_digest(otp.code_hash, _hash(code.strip())):
        otp.attempts += 1
        db.commit()
        left = s.otp_max_attempts - otp.attempts
        raise TwiggyError("OTP_INVALID", f"That code is wrong. {left} tr{'y' if left == 1 else 'ies'} left." if left else
                          "Too many wrong tries. Request a new code.")
    otp.consumed_at = now
    db.commit()


# ----- login (second step) -----
def start_login(db: Session, user: User) -> dict:
    """Called only after the password was verified."""
    return _issue(db, purpose="login", email=user.email, user_id=user.id)


def finish_login(db: Session, challenge_id: str, code: str) -> User:
    try:
        cid = uuid.UUID(challenge_id)
    except ValueError:
        cid = None
    otp = None if cid is None else db.scalar(
        select(LoginOtp).where(LoginOtp.id == cid, LoginOtp.purpose == "login").with_for_update())
    _check(db, otp, code)
    user = db.get(User, otp.user_id) if otp.user_id else None
    if user is None:
        raise TwiggyError("OTP_INVALID", "That code is wrong or has been used. Request a new one.")
    return user


# ----- forgot password -----
RESET_GENERIC = "If an account exists for this email, we've sent a 6-digit code to reset the password. It's valid for 5 minutes."


def start_reset(db: Session, email: str) -> dict:
    """Same answer whether or not the account exists (no account enumeration)."""
    email = email.strip().lower()
    if email == get_settings().demo_email.lower():
        # Its codes are shown on screen, so anyone could otherwise lock reviewers out of the shared demo account.
        raise TwiggyError("FORBIDDEN", "The demo account's password can't be changed. Use the password in the README.")
    user = db.scalar(select(User).where(User.email == email, User.is_eval_user.is_(False)))
    if user is None:
        return {"otp_required": True, "message": RESET_GENERIC, "demo": False}
    out = _issue(db, purpose="reset", email=email, user_id=user.id)
    if not out.get("demo_code"):
        out["message"] = RESET_GENERIC
    out.pop("challenge_id", None)
    return out


def finish_reset(db: Session, email: str, code: str) -> User:
    email = email.strip().lower()
    otp = db.scalar(select(LoginOtp).where(LoginOtp.email == email, LoginOtp.purpose == "reset",
                                           LoginOtp.consumed_at.is_(None))
                    .order_by(LoginOtp.created_at.desc()).with_for_update())
    _check(db, otp, code)
    user = db.get(User, otp.user_id) if otp.user_id else None
    if user is None:
        raise TwiggyError("OTP_INVALID", "That code is wrong or has been used. Request a new one.")
    return user


# ----- signup (email verification) -----
def start_signup(db: Session, email: str) -> dict:
    email = email.strip().lower()
    if db.scalar(select(User.id).where(User.email == email)):
        raise TwiggyError("EMAIL_TAKEN", "An account with this email already exists. Log in instead.")
    return _issue(db, purpose="signup", email=email, user_id=None)


def verify_signup(db: Session, email: str, code: str | None) -> None:
    if not code:
        raise TwiggyError("OTP_INVALID", "Enter the 6-digit code we emailed you.")
    otp = db.scalar(select(LoginOtp).where(LoginOtp.email == email.strip().lower(), LoginOtp.purpose == "signup",
                                           LoginOtp.consumed_at.is_(None))
                    .order_by(LoginOtp.created_at.desc()).with_for_update())
    _check(db, otp, code)
