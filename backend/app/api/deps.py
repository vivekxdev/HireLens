import uuid
from dataclasses import dataclass
from datetime import datetime, timezone

import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import decode_access_token
from app.db.session import get_db
from app.models import User, UserSession

bearer_scheme = HTTPBearer(auto_error=False)


@dataclass(frozen=True)
class CurrentAuth:
    user: User
    session_id: uuid.UUID | None


def _credentials_exception() -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Could not validate credentials",
        headers={"WWW-Authenticate": "Bearer"},
    )


def _resolve_current_auth(
    credentials: HTTPAuthorizationCredentials | None,
    db: Session,
) -> CurrentAuth:
    if credentials is None:
        raise _credentials_exception()

    try:
        payload = decode_access_token(credentials.credentials)
        subject = payload["sub"]
        org_id_value = payload["org_id"]
        if not isinstance(subject, str) or not isinstance(org_id_value, str):
            raise _credentials_exception()
        user_id = uuid.UUID(subject)
        org_id = uuid.UUID(org_id_value)

        token_version_value = payload.get("ver")
        if token_version_value is not None and (
            isinstance(token_version_value, bool)
            or not isinstance(token_version_value, int)
            or token_version_value < 1
        ):
            raise _credentials_exception()

        session_id_value = payload.get("sid")
        session_id: uuid.UUID | None = None
        if session_id_value is not None:
            if not isinstance(session_id_value, str):
                raise _credentials_exception()
            session_id = uuid.UUID(session_id_value)
    except (jwt.InvalidTokenError, KeyError, TypeError, ValueError) as exc:
        raise _credentials_exception() from exc

    user = db.scalar(
        select(User).where(User.id == user_id, User.org_id == org_id)
    )
    if user is None or user.email_verified_at is None or not user.is_active:
        raise _credentials_exception()

    if token_version_value is None:
        if user.token_version != 1:
            raise _credentials_exception()
    elif user.token_version != token_version_value:
        raise _credentials_exception()

    if session_id is not None:
        session = db.scalar(
            select(UserSession).where(
                UserSession.id == session_id,
                UserSession.user_id == user.id,
                UserSession.org_id == user.org_id,
            )
        )
        now = datetime.now(timezone.utc)
        if (
            session is None
            or session.revoked_at is not None
            or session.expires_at <= now
        ):
            raise _credentials_exception()
    return CurrentAuth(user=user, session_id=session_id)


def get_current_auth(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> CurrentAuth:
    return _resolve_current_auth(credentials, db)


def get_current_user(
    auth: CurrentAuth = Depends(get_current_auth),
) -> User:
    return auth.user


def require_admin(current_user: User = Depends(get_current_user)) -> User:
    if current_user.role != "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Admin privileges required",
        )
    return current_user


def require_job_manager(current_user: User = Depends(get_current_user)) -> User:
    if current_user.role not in {"admin", "recruiter"}:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Insufficient permissions",
        )
    return current_user
