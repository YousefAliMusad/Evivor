import re
import secrets
from datetime import timedelta

from flask import Blueprint, current_app, g
from sqlalchemy import update
from sqlalchemy.exc import IntegrityError

from .. import rate_limit
from ..access import active_link
from ..errors import ApiError
from ..extensions import db
from ..models import (
    INVITATION_ACTIVE,
    INVITATION_CANCELLED,
    INVITATION_CONSUMED,
    INVITATION_EXPIRED,
    ROLE_CAREGIVER,
    ROLE_ELDER,
    CaregiverLink,
    PairingInvitation,
    User,
)
from ..responses import ok
from ..security import client_ip, keyed_hash, require_auth, sha256_hex
from ..serializers import invitation_status
from ..timeutil import iso, utcnow
from ..validation import json_body

bp = Blueprint("pairing", __name__, url_prefix="/api/v1/pairing")

# No 0/O, 1/I/L so codes are easy to read aloud and type.
CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"
CODE_LENGTH = 8
_TOKEN_RE = re.compile(r"^[A-Za-z0-9_-]{32,128}$")


def _new_code() -> str:
    return "".join(secrets.choice(CODE_ALPHABET) for _ in range(CODE_LENGTH))


def normalize_code(raw) -> str | None:
    if not isinstance(raw, str):
        return None
    value = re.sub(r"[\s\-]", "", raw).upper()
    if len(value) != CODE_LENGTH or any(ch not in CODE_ALPHABET for ch in value):
        return None
    return value


def _retire_active(elder_id: str, now) -> None:
    for item in PairingInvitation.query.filter_by(elder_user_id=elder_id, status=INVITATION_ACTIVE).all():
        if item.expires_at <= now:
            item.status = INVITATION_EXPIRED
        else:
            item.status = INVITATION_CANCELLED
            item.cancelled_at = now
    db.session.flush()


@bp.post("/invitations")
@require_auth(ROLE_ELDER)
def create_invitation():
    lifetime = current_app.config["PAIRING_INVITATION_TTL_SECONDS"]
    for _ in range(5):
        now = utcnow()
        _retire_active(g.user.id, now)
        token = secrets.token_urlsafe(32)
        code = _new_code()
        invitation = PairingInvitation(
            elder_user_id=g.user.id,
            token_hash=sha256_hex(token),
            code_hash=keyed_hash(code),
            status=INVITATION_ACTIVE,
            created_at=now,
            expires_at=now + timedelta(seconds=lifetime),
        )
        db.session.add(invitation)
        try:
            db.session.commit()
        except IntegrityError:
            # Code collision or a concurrent regenerate; retry with fresh secrets.
            db.session.rollback()
            continue
        return ok(
            {
                "invitation": invitation_status(invitation, now),
                # Shown once. Only hashes are stored, so they cannot be retrieved again.
                "qr_payload": token,
                "manual_code": code,
                "lifetime_seconds": lifetime,
                "server_time": iso(now),
            },
            201,
        )
    raise ApiError(503, "invitation_unavailable", "Could not create an invitation, try again")


@bp.get("/invitations/current")
@require_auth(ROLE_ELDER)
def current_invitation():
    now = utcnow()
    latest = (
        PairingInvitation.query.filter_by(elder_user_id=g.user.id)
        .order_by(PairingInvitation.created_at.desc())
        .first()
    )
    if latest is not None and latest.status == INVITATION_ACTIVE and latest.expires_at <= now:
        latest.status = INVITATION_EXPIRED
        db.session.commit()
    return ok({"invitation": invitation_status(latest, now) if latest else None, "server_time": iso(now)})


@bp.delete("/invitations/current")
@require_auth(ROLE_ELDER)
def cancel_invitation():
    now = utcnow()
    had_active = (
        PairingInvitation.query.filter_by(elder_user_id=g.user.id, status=INVITATION_ACTIVE).count() > 0
    )
    _retire_active(g.user.id, now)
    db.session.commit()
    return ok({"cancelled": had_active})


def _reject(invitation: PairingInvitation, now):
    if invitation.status == INVITATION_CONSUMED:
        raise ApiError(409, "invitation_used", "This invitation was already used")
    if invitation.status == INVITATION_CANCELLED:
        raise ApiError(410, "invitation_cancelled", "This invitation was cancelled")
    if invitation.status == INVITATION_EXPIRED or invitation.expires_at <= now:
        if invitation.status == INVITATION_ACTIVE:
            invitation.status = INVITATION_EXPIRED
            db.session.commit()
        raise ApiError(410, "invitation_expired", "This invitation has expired")


@bp.post("/redeem")
@require_auth(ROLE_CAREGIVER)
def redeem():
    data = json_body()
    caregiver: User = g.user
    keys = [f"user:{caregiver.id}", f"ip:{client_ip()}"]
    max_failures, window = rate_limit.pairing_limits()
    if rate_limit.is_limited("pairing", keys, max_failures, window):
        raise ApiError(429, "too_many_attempts", "Too many invalid codes. Wait a few minutes and try again.")

    if "token" in data:
        token = data.get("token")
        if not isinstance(token, str) or not _TOKEN_RE.match(token):
            raise ApiError(404, "invitation_invalid", "This QR code is not a valid EVIVor invitation")
        invitation = PairingInvitation.query.filter_by(token_hash=sha256_hex(token)).first()
        manual = False
    elif "code" in data:
        code = normalize_code(data.get("code"))
        if code is None:
            raise ApiError(
                422, "validation_failed", "The code must be 8 letters and numbers", {"fields": {"code": "invalid_code"}}
            )
        invitation = PairingInvitation.query.filter_by(code_hash=keyed_hash(code)).first()
        manual = True
    else:
        raise ApiError(422, "validation_failed", "Provide a token or a code", {"fields": {"code": "required"}})

    if invitation is None:
        rate_limit.record_failure("pairing", keys)
        raise ApiError(404, "invitation_invalid", "This invitation code is not valid")

    now = utcnow()
    try:
        _reject(invitation, now)
    except ApiError:
        if manual:
            rate_limit.record_failure("pairing", keys)
        raise

    elder = db.session.get(User, invitation.elder_user_id)
    if active_link(elder.id, caregiver.id) is not None:
        # Leave the invitation usable for another family member.
        raise ApiError(409, "already_linked", "You are already linked to this person", {"elder_id": elder.id})

    consumed = db.session.execute(
        update(PairingInvitation)
        .where(
            PairingInvitation.id == invitation.id,
            PairingInvitation.status == INVITATION_ACTIVE,
            PairingInvitation.expires_at > now,
        )
        .values(status=INVITATION_CONSUMED, consumed_at=now, consumed_by_user_id=caregiver.id)
        .execution_options(synchronize_session=False)
    )
    if consumed.rowcount != 1:
        db.session.rollback()
        db.session.refresh(invitation)
        _reject(invitation, now)
        raise ApiError(409, "invitation_used", "This invitation was already used")

    link = CaregiverLink.query.filter_by(elder_user_id=elder.id, caregiver_user_id=caregiver.id).first()
    if link is None:
        link = CaregiverLink(elder_user_id=elder.id, caregiver_user_id=caregiver.id)
        db.session.add(link)
    link.removed_at = None
    link.linked_at = now
    link.invitation_id = invitation.id
    try:
        db.session.commit()
    except IntegrityError:
        db.session.rollback()
        raise ApiError(409, "already_linked", "You are already linked to this person", {"elder_id": elder.id})

    return ok(
        {
            "elder": {"id": elder.id, "full_name": elder.full_name},
            "link": {"id": link.id, "linked_at": iso(link.linked_at)},
        }
    )
