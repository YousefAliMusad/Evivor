import hashlib
import hmac
import secrets
from datetime import timedelta
from functools import wraps

from flask import current_app, g, request
from itsdangerous import BadSignature, SignatureExpired, URLSafeTimedSerializer
from werkzeug.security import check_password_hash, generate_password_hash

from .errors import ApiError
from .extensions import db
from .models import Device, RefreshSession, User
from .timeutil import utcnow

# Werkzeug's default is scrypt; a precomputed hash keeps login timing similar for unknown phones.
_DUMMY_PASSWORD_HASH = generate_password_hash("evivor-timing-equaliser")


def hash_password(password: str) -> str:
    return generate_password_hash(password)


def verify_password(password_hash: str | None, password: str) -> bool:
    if password_hash is None:
        check_password_hash(_DUMMY_PASSWORD_HASH, password)
        return False
    return check_password_hash(password_hash, password)


def sha256_hex(value: str) -> str:
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def keyed_hash(value: str) -> str:
    """HMAC with the server secret so low-entropy values (manual codes) cannot be brute-forced offline."""
    key = current_app.config["SECRET_KEY"].encode("utf-8")
    return hmac.new(key, value.encode("utf-8"), hashlib.sha256).hexdigest()


def _serializer() -> URLSafeTimedSerializer:
    return URLSafeTimedSerializer(current_app.config["SECRET_KEY"], salt="evivor.access")


def issue_session(user: User) -> dict:
    now = utcnow()
    refresh_token = secrets.token_urlsafe(32)
    session = RefreshSession(
        user_id=user.id,
        token_hash=sha256_hex(refresh_token),
        created_at=now,
        last_used_at=now,
        expires_at=now + timedelta(seconds=current_app.config["REFRESH_TOKEN_TTL_SECONDS"]),
    )
    db.session.add(session)
    db.session.flush()
    return _token_pair(session, refresh_token)


def _token_pair(session: RefreshSession, refresh_token: str) -> dict:
    ttl = current_app.config["ACCESS_TOKEN_TTL_SECONDS"]
    access_token = _serializer().dumps({"sid": session.id, "uid": session.user_id})
    return {
        "access_token": access_token,
        "refresh_token": refresh_token,
        "token_type": "Bearer",
        "access_token_expires_in_seconds": ttl,
    }


def rotate_refresh_token(refresh_token: str) -> tuple[RefreshSession, dict]:
    now = utcnow()
    presented_hash = sha256_hex(refresh_token)
    session = RefreshSession.query.filter_by(token_hash=presented_hash).first()
    if session is None:
        reused = RefreshSession.query.filter_by(previous_token_hash=presented_hash).first()
        if reused is not None and reused.revoked_at is None:
            # A rotated-out token was replayed: treat the session as compromised.
            reused.revoked_at = now
            db.session.commit()
        raise ApiError(401, "invalid_refresh_token", "Session is no longer valid")
    if not session.is_active(now):
        raise ApiError(401, "invalid_refresh_token", "Session is no longer valid")

    new_refresh = secrets.token_urlsafe(32)
    session.previous_token_hash = session.token_hash
    session.token_hash = sha256_hex(new_refresh)
    session.last_used_at = now
    db.session.flush()
    return session, _token_pair(session, new_refresh)


def revoke_session(session_id: str) -> None:
    session = db.session.get(RefreshSession, session_id)
    if session is not None and session.revoked_at is None:
        session.revoked_at = utcnow()


def _authenticate_request() -> None:
    header = request.headers.get("Authorization", "")
    scheme, _, token = header.partition(" ")
    if scheme.lower() != "bearer" or not token:
        raise ApiError(401, "unauthenticated", "Authentication required")
    try:
        claims = _serializer().loads(token, max_age=current_app.config["ACCESS_TOKEN_TTL_SECONDS"])
    except SignatureExpired:
        raise ApiError(401, "token_expired", "Access token expired")
    except BadSignature:
        raise ApiError(401, "unauthenticated", "Invalid access token")

    session = db.session.get(RefreshSession, claims.get("sid"))
    if session is None or session.user_id != claims.get("uid") or not session.is_active(utcnow()):
        raise ApiError(401, "unauthenticated", "Session is no longer valid")
    g.session_id = session.id
    g.user = session.user


def require_auth(role: str | None = None):
    def decorator(view):
        @wraps(view)
        def wrapper(*args, **kwargs):
            _authenticate_request()
            if role is not None and g.user.role != role:
                raise ApiError(403, "forbidden_role", f"This action requires a {role} account")
            return view(*args, **kwargs)

        return wrapper

    return decorator


def require_device(view):
    @wraps(view)
    def wrapper(*args, **kwargs):
        header = request.headers.get("Authorization", "")
        scheme, _, key = header.partition(" ")
        if scheme.lower() != "device" or not key:
            raise ApiError(401, "device_unauthenticated", "Device key required")
        device = Device.query.filter_by(api_key_hash=sha256_hex(key)).first()
        if device is None:
            raise ApiError(401, "device_unauthenticated", "Unknown device key")
        g.device = device
        return view(*args, **kwargs)

    return wrapper


def client_ip() -> str:
    return request.remote_addr or "unknown"
