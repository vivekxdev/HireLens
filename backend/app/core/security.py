import hashlib
import hmac
import secrets
import uuid
from datetime import datetime, timedelta, timezone

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError

from app.core.config import get_settings

ALGORITHM = "HS256"
PASSWORD_MIN_LENGTH = 8
PASSWORD_MAX_LENGTH = 128
OTP_LENGTH = 6
OTP_EXPIRE_MINUTES = 10
OTP_MAX_ATTEMPTS = 5
OTP_RESEND_COOLDOWN_SECONDS = 60
_OTP_SPACE = 10**OTP_LENGTH

_password_hasher = PasswordHasher()
_DUMMY_PASSWORD_HASH = _password_hasher.hash("hirelens-dummy-password")


def hash_password(password: str) -> str:
    return _password_hasher.hash(password)


def verify_password(password: str, password_hash: str) -> bool:
    try:
        return _password_hasher.verify(password_hash, password)
    except (VerificationError, InvalidHashError):
        return False


def verify_dummy_password(password: str) -> None:
    verify_password(password, _DUMMY_PASSWORD_HASH)


def generate_otp_code() -> str:
    return f"{secrets.randbelow(_OTP_SPACE):0{OTP_LENGTH}d}"


def _otp_hmac_key(purpose: str) -> bytes:
    settings = get_settings()
    return f"hirelens:auth-otp:{purpose}".encode() + b"\x00" + settings.jwt_secret.encode()


def hash_otp_code(code: str, purpose: str) -> str:
    return hmac.new(
        _otp_hmac_key(purpose),
        code.encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()


def verify_otp_code(code: str, code_hash: str, purpose: str) -> bool:
    return hmac.compare_digest(hash_otp_code(code, purpose), code_hash)


def create_access_token(
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    role: str,
    expires_delta: timedelta | None = None,
    *,
    token_version: int | None = None,
    session_id: uuid.UUID | None = None,
) -> str:
    settings = get_settings()
    now = datetime.now(timezone.utc)
    expires_at = now + (
        expires_delta
        if expires_delta is not None
        else timedelta(minutes=settings.jwt_expire_minutes)
    )
    payload: dict[str, object] = {
        "sub": str(user_id),
        "org_id": str(org_id),
        "role": role,
        "iat": now,
        "exp": expires_at,
    }
    if token_version is not None:
        payload["ver"] = token_version
    if session_id is not None:
        payload["sid"] = str(session_id)
    return jwt.encode(payload, settings.jwt_secret, algorithm=ALGORITHM)


def decode_access_token(token: str) -> dict[str, object]:
    settings = get_settings()
    return jwt.decode(
        token,
        settings.jwt_secret,
        algorithms=[ALGORITHM],
        options={"require": ["exp", "iat", "sub", "org_id", "role"]},
    )
