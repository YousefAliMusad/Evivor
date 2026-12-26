from flask import Blueprint, g, request

from .. import rate_limit
from ..errors import ApiError
from ..extensions import db
from ..models import ROLE_CAREGIVER, ROLE_ELDER, ROLES, CaregiverProfile, ElderProfile, PushToken, User
from ..responses import ok
from ..security import client_ip, hash_password, issue_session, require_auth, revoke_session, rotate_refresh_token, verify_password
from ..serializers import account, elder_profile
from ..timeutil import utcnow
from ..validation import FieldErrors, elder_profile_fields, email_field, json_body, password_field, phone_field, text_field

bp = Blueprint("auth", __name__, url_prefix="/api/v1/auth")

MIN_PASSWORD = {ROLE_CAREGIVER: 8, ROLE_ELDER: 6}


def _me_payload(user: User) -> dict:
    payload = {"user": account(user)}
    if user.role == ROLE_ELDER:
        payload["elder_profile"] = elder_profile(user)
    else:
        payload["caregiver_profile"] = {
            "avatar_url": user.caregiver_profile.avatar_url if user.caregiver_profile else None
        }
    return payload


@bp.post("/register")
def register():
    data = json_body()
    errors = FieldErrors()
    role = data.get("role")
    if role not in ROLES:
        errors.add("role", "invalid_role")
        errors.raise_if_any()

    full_name = text_field(data, "full_name", errors, required=True, min_len=2, max_len=120)
    phone = phone_field(data, "phone", errors, required=True)
    password = password_field(data, errors, min_len=MIN_PASSWORD[role])
    email = email_field(data, errors) if role == ROLE_CAREGIVER else None
    profile_values = elder_profile_fields(data, errors, utcnow().date()) if role == ROLE_ELDER else {}
    avatar_url = None
    if role == ROLE_CAREGIVER:
        avatar_url = text_field(data, "avatar_url", errors, required=False, max_len=500)
        if avatar_url and not avatar_url.startswith("https://"):
            errors.add("avatar_url", "must_be_https_url")
    errors.raise_if_any()

    if User.query.filter_by(phone=phone).first() is not None:
        raise ApiError(409, "phone_taken", "An account with this mobile number already exists")

    user = User(role=role, full_name=full_name, phone=phone, email=email, password_hash=hash_password(password))
    db.session.add(user)
    db.session.flush()
    if role == ROLE_ELDER:
        db.session.add(ElderProfile(user_id=user.id, **profile_values))
    else:
        db.session.add(CaregiverProfile(user_id=user.id, avatar_url=avatar_url))
    tokens = issue_session(user)
    db.session.commit()
    return ok({**_me_payload(user), "tokens": tokens}, 201)


@bp.post("/login")
def login():
    data = json_body()
    errors = FieldErrors()
    phone = phone_field(data, "phone", errors, required=True)
    password = data.get("password")
    if not isinstance(password, str) or not password:
        errors.add("password", "required")
    errors.raise_if_any()

    keys = [f"phone:{phone}", f"ip:{client_ip()}"]
    max_failures, window = rate_limit.login_limits()
    if rate_limit.is_limited("login", keys, max_failures, window):
        raise ApiError(429, "too_many_attempts", "Too many failed sign-in attempts. Try again later.")

    user = User.query.filter_by(phone=phone).first()
    if not verify_password(user.password_hash if user else None, password):
        rate_limit.record_failure("login", keys)
        raise ApiError(401, "invalid_credentials", "Mobile number or password is incorrect")

    rate_limit.clear("login", f"phone:{phone}")
    tokens = issue_session(user)
    db.session.commit()
    return ok({**_me_payload(user), "tokens": tokens})


@bp.post("/refresh")
def refresh():
    data = json_body()
    token = data.get("refresh_token")
    if not isinstance(token, str) or not token or len(token) > 200:
        raise ApiError(401, "invalid_refresh_token", "Session is no longer valid")
    session, tokens = rotate_refresh_token(token)
    db.session.commit()
    return ok({**_me_payload(session.user), "tokens": tokens})


@bp.post("/logout")
@require_auth()
def logout():
    revoke_session(g.session_id)
    body = request.get_json(silent=True)
    push_token = body.get("push_token") if isinstance(body, dict) else None
    if isinstance(push_token, str):
        token = PushToken.query.filter_by(token=push_token, user_id=g.user.id).first()
        if token is not None and token.disabled_at is None:
            token.disabled_at = utcnow()
    db.session.commit()
    return ok({"logged_out": True})


@bp.get("/me")
@require_auth()
def me():
    return ok(_me_payload(g.user))
