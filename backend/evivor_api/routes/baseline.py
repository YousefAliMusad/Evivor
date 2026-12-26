from flask import Blueprint, current_app, g

from ..access import resolve_elder_for_request
from ..baseline import active_profiles, active_session, expire_stale_sessions, finalize, start_session
from ..errors import ApiError
from ..extensions import db
from ..models import (
    BASELINE_ACTIVITIES,
    BASELINE_SESSION_ACTIVE,
    BASELINE_SESSION_CANCELLED,
    BaselineSession,
    Device,
)
from ..responses import ok
from ..security import require_auth
from ..serializers import baseline_profile, baseline_session
from ..timeutil import utcnow
from ..validation import FieldErrors, json_body

bp = Blueprint("baseline", __name__, url_prefix="/api/v1/baseline")


def _owned_session(session_id: str, elder_id: str) -> BaselineSession:
    session = db.session.get(BaselineSession, session_id)
    if session is None or session.elder_user_id != elder_id:
        raise ApiError(404, "baseline_session_not_found", "Baseline session not found")
    return session


@bp.get("")
@require_auth()
def read_baseline():
    """Baseline status for the elder: active calibration session and reference profiles."""
    elder = resolve_elder_for_request()
    expire_stale_sessions(elder.id)
    session = active_session(elder.id)
    profiles = active_profiles(elder.id)
    if session is not None:
        status = "collecting"
    elif profiles:
        status = "ready"
    else:
        status = "none"
    return ok(
        {
            "status": status,
            "current_session": baseline_session(session) if session else None,
            "profiles": [baseline_profile(item) for item in profiles],
            "activities_covered": [item.activity for item in profiles],
            "allowed_activities": list(BASELINE_ACTIVITIES),
            "algorithm_version": current_app.config["BASELINE_ALGORITHM_VERSION"],
        }
    )


@bp.post("/sessions")
@require_auth()
def start_baseline_session():
    """Open a safe calibration session. The elder or a linked caregiver may start one."""
    elder = resolve_elder_for_request()
    data = json_body()
    errors = FieldErrors()

    activity = data.get("activity")
    if activity not in BASELINE_ACTIVITIES:
        errors.add("activity", "invalid_activity")

    consent = data.get("consent_version")
    if isinstance(consent, str) and consent.strip():
        consent = consent.strip()
    else:
        errors.add("consent_version", "required")

    minimum = current_app.config["BASELINE_MIN_SAMPLES"]
    target = data.get("target_samples", minimum)
    if isinstance(target, bool) or not isinstance(target, int):
        errors.add("target_samples", "invalid")
    elif target < minimum:
        errors.add("target_samples", "below_minimum")
    elif target > 5000:
        errors.add("target_samples", "invalid")
    errors.raise_if_any()

    device = Device.query.filter_by(elder_user_id=elder.id).first()
    session = start_session(
        elder_id=elder.id,
        activity=activity,
        consent_version=consent,
        created_by=g.user.id,
        device_id=device.id if device else None,
        target_samples=target,
    )
    return ok({"session": baseline_session(session), "allowed_activities": list(BASELINE_ACTIVITIES)}, 201)


@bp.post("/sessions/<session_id>/complete")
@require_auth()
def complete_baseline_session(session_id: str):
    elder = resolve_elder_for_request()
    session = _owned_session(session_id, elder.id)
    if session.status != BASELINE_SESSION_ACTIVE:
        raise ApiError(409, "baseline_session_not_active", "Baseline session is not active")
    if session.expires_at <= utcnow():
        raise ApiError(409, "baseline_session_expired", "Baseline session has expired")
    if int(session.received_samples or 0) < int(session.target_samples):
        # A reference profile may only be built from genuine, sufficient device data.
        raise ApiError(
            409,
            "baseline_samples_insufficient",
            "Baseline session has not received enough samples",
        )
    profile = finalize(session)
    return ok({"session": baseline_session(session), "profile": baseline_profile(profile)})


@bp.post("/sessions/<session_id>/cancel")
@require_auth()
def cancel_baseline_session(session_id: str):
    elder = resolve_elder_for_request()
    session = _owned_session(session_id, elder.id)
    if session.status == BASELINE_SESSION_ACTIVE:
        session.status = BASELINE_SESSION_CANCELLED
        db.session.commit()
    return ok({"session": baseline_session(session)})
