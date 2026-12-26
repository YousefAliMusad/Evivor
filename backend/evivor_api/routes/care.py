from datetime import timedelta

from flask import Blueprint, g, request
from sqlalchemy import update

from ..access import active_link, active_links_for_elder, resolve_elder_for_request
from ..alerts import create_alert
from ..errors import ApiError
from ..extensions import db
from ..models import ALERT_SOS, ROLE_CAREGIVER, ROLE_ELDER, Alert, CaregiverLink, Device, ElderProfile, PushToken, VitalReading
from ..push import is_expo_push_token
from ..responses import ok
from ..security import require_auth, sha256_hex
from ..serializers import UNITS, alert, caregiver_member, device, elder_profile, reading
from ..timeutil import iso, utcnow
from ..validation import FieldErrors, json_body, sos_location

bp = Blueprint("care", __name__, url_prefix="/api/v1")


def _active_alert_count(elder_id: str) -> int:
    return Alert.query.filter_by(elder_user_id=elder_id, acknowledged_at=None).count()


def _latest_reading(elder_id: str) -> VitalReading | None:
    return (
        VitalReading.query.filter_by(elder_user_id=elder_id)
        .order_by(VitalReading.recorded_at.desc())
        .first()
    )


@bp.get("/caregivers/me/elders")
@require_auth(ROLE_CAREGIVER)
def my_elders():
    links = (
        CaregiverLink.query.filter_by(caregiver_user_id=g.user.id, removed_at=None)
        .order_by(CaregiverLink.linked_at.asc())
        .all()
    )
    today = utcnow().date()
    items = []
    for link in links:
        elder = link.elder
        profile = elder.elder_profile
        dev = Device.query.filter_by(elder_user_id=elder.id).first()
        items.append(
            {
                "id": elder.id,
                "full_name": elder.full_name,
                "age_years": profile.current_age(today) if profile else None,
                "linked_at": iso(link.linked_at),
                "device_status": dev.status if dev else "not_registered",
                "active_alert_count": _active_alert_count(elder.id),
            }
        )
    return ok({"elders": items})


@bp.get("/elders/me/caregivers")
@require_auth(ROLE_ELDER)
def my_caregivers():
    return ok({"caregivers": [caregiver_member(link) for link in active_links_for_elder(g.user.id)]})


@bp.delete("/elders/me/caregivers/<caregiver_id>")
@require_auth(ROLE_ELDER)
def remove_caregiver(caregiver_id: str):
    link = active_link(g.user.id, caregiver_id)
    if link is None:
        raise ApiError(404, "caregiver_not_found", "This person is not on your care team")
    link.removed_at = utcnow()
    db.session.commit()
    return ok({"removed": True, "caregiver_id": caregiver_id})


# Location freshness threshold: locations older than this are considered stale.
ELDER_LOCATION_STALE_SECONDS = 5 * 60


def _is_location_fresh(captured_at, now) -> bool:
    if captured_at is None:
        return False
    return (now - captured_at).total_seconds() <= ELDER_LOCATION_STALE_SECONDS


@bp.post("/elders/me/location")
@require_auth(ROLE_ELDER)
def elder_location():
    """Store the elder's latest genuine location for fall-alert context.

    Consent-based: only the authenticated elder can write their own location.
    Never fabricates coordinates; absent location means unavailable.
    """
    data = json_body()
    errors = FieldErrors()
    location = sos_location(data, errors)
    errors.raise_if_any()

    now = utcnow()
    profile = db.session.get(ElderProfile, g.user.id)
    if profile is None:
        profile = ElderProfile(user_id=g.user.id)
        db.session.add(profile)

    if location is not None:
        profile.location_lat = location["latitude"]
        profile.location_lon = location["longitude"]
        profile.location_accuracy_m = location["accuracy_m"]
        profile.location_captured_at = location["captured_at"] or now
        profile.location_source = location["source"]
    else:
        # Clear stale location when no fix is available.
        profile.location_lat = None
        profile.location_lon = None
        profile.location_accuracy_m = None
        profile.location_captured_at = None
        profile.location_source = None

    db.session.commit()
    return ok(
        {
            "location": _elder_location_payload(profile),
            "fresh": _is_location_fresh(profile.location_captured_at, now),
            "server_time": iso(now),
        }
    )


@bp.get("/elders/me/location")
@require_auth(ROLE_ELDER)
def elder_location_get():
    """Return the elder's latest reported location and whether it is fresh.

    Consent-based: only the authenticated elder can read their own location.
    Caregivers access elder location only through fall-alert payloads.
    """
    profile = db.session.get(ElderProfile, g.user.id)
    if profile is None:
        profile = ElderProfile(user_id=g.user.id)
        db.session.add(profile)
        db.session.commit()
    now = utcnow()
    return ok(
        {
            "location": _elder_location_payload(profile),
            "fresh": _is_location_fresh(profile.location_captured_at, now),
            "server_time": iso(now),
        }
    )


@bp.post("/elders/me/device")
@require_auth(ROLE_ELDER)
def claim_own_device():
    """Safely associate an existing registered wearable with the authenticated Elder.

    The serial and unpersisted API key must both match the existing Device row.
    Reassigning an already associated device is rejected; no automatic Elder is chosen.
    """
    data = json_body()
    serial = data.get("serial")
    api_key = data.get("api_key")
    if not isinstance(serial, str) or not serial.strip():
        raise ApiError(422, "validation_failed", "Device serial is required", {"fields": {"serial": "required"}})
    if not isinstance(api_key, str) or not api_key:
        raise ApiError(422, "validation_failed", "Device API key is required", {"fields": {"api_key": "required"}})

    dev = Device.query.filter_by(serial=serial.strip()).first()
    if dev is None:
        raise ApiError(404, "device_not_found", "This wearable is not registered")
    if dev.api_key_hash != sha256_hex(api_key):
        raise ApiError(401, "device_key_invalid", "The wearable key does not match this device")
    if dev.elder_user_id is not None and dev.elder_user_id != g.user.id:
        raise ApiError(409, "device_already_associated", "This wearable is associated with another Elder")

    dev.elder_user_id = g.user.id
    dev.status = "unknown" if dev.last_seen_at is None else dev.status
    db.session.commit()
    return ok({"device": device(dev)})


def _elder_location_payload(profile: ElderProfile) -> dict | None:
    if profile.location_lat is None or profile.location_lon is None:
        return None
    return {
        "latitude": profile.location_lat,
        "longitude": profile.location_lon,
        "accuracy_m": profile.location_accuracy_m,
        "captured_at": iso(profile.location_captured_at) if profile.location_captured_at else None,
        "source": profile.location_source or "gps",
    }


@bp.post("/elders/me/sos")
@require_auth(ROLE_ELDER)
def elder_sos():
    payload = request.get_json(silent=True)
    data = payload if isinstance(payload, dict) else {}
    errors = FieldErrors()
    location = sos_location(data, errors)
    errors.raise_if_any()
    dev = Device.query.filter_by(elder_user_id=g.user.id).first()
    created, _, push = create_alert(
        elder_id=g.user.id,
        alert_type=ALERT_SOS,
        source="app",
        device_id=dev.id if dev else None,
        location=location,
    )
    return ok({"alert": alert(created), "notification": push.as_dict() if push else None}, 201)


@bp.get("/overview")
@require_auth()
def overview():
    elder = resolve_elder_for_request()
    latest = _latest_reading(elder.id)
    return ok(
        {
            "elder": elder_profile(elder),
            "device": device(Device.query.filter_by(elder_user_id=elder.id).first()),
            "latest_reading": reading(latest) if latest else None,
            "active_alert_count": _active_alert_count(elder.id),
            "care_team": [caregiver_member(link) for link in active_links_for_elder(elder.id)],
            "units": UNITS,
            "server_time": iso(utcnow()),
        }
    )


@bp.get("/alerts")
@require_auth()
def list_alerts():
    elder = resolve_elder_for_request()
    status = request.args.get("status", "all")
    if status not in ("all", "active", "acknowledged"):
        raise ApiError(422, "validation_failed", "Unknown status filter", {"fields": {"status": "invalid"}})
    limit = request.args.get("limit", default=50, type=int)
    if limit is None or not 1 <= limit <= 200:
        raise ApiError(422, "validation_failed", "limit must be 1-200", {"fields": {"limit": "invalid"}})
    query = Alert.query.filter_by(elder_user_id=elder.id)
    if status == "active":
        query = query.filter(Alert.acknowledged_at.is_(None))
    elif status == "acknowledged":
        query = query.filter(Alert.acknowledged_at.is_not(None))
    items = query.order_by(Alert.occurred_at.desc()).limit(limit).all()
    return ok({"alerts": [alert(item) for item in items]})


@bp.get("/readings")
@require_auth()
def list_readings():
    elder = resolve_elder_for_request()
    hours = request.args.get("hours", default=12, type=int)
    if hours is None or not 1 <= hours <= 168:
        raise ApiError(422, "validation_failed", "hours must be 1-168", {"fields": {"hours": "invalid"}})
    since = utcnow() - timedelta(hours=hours)
    items = (
        VitalReading.query.filter(VitalReading.elder_user_id == elder.id, VitalReading.recorded_at >= since)
        .order_by(VitalReading.recorded_at.asc())
        .limit(2000)
        .all()
    )
    return ok({"readings": [reading(item) for item in items], "units": UNITS, "hours": hours})


@bp.post("/alerts/<alert_id>/acknowledge")
@require_auth(ROLE_CAREGIVER)
def acknowledge(alert_id: str):
    item = db.session.get(Alert, alert_id)
    if item is None or active_link(item.elder_user_id, g.user.id) is None:
        raise ApiError(404, "alert_not_found", "Alert not found")
    if item.acknowledged_at is None:
        # First acknowledger wins; later calls are idempotent and keep the original record.
        db.session.execute(
            update(Alert)
            .where(Alert.id == item.id, Alert.acknowledged_at.is_(None))
            .values(acknowledged_at=utcnow(), acknowledged_by_user_id=g.user.id)
            .execution_options(synchronize_session=False)
        )
        db.session.commit()
        db.session.refresh(item)
    return ok({"alert": alert(item)})


@bp.post("/push-tokens")
@require_auth()
def register_push_token():
    data = json_body()
    token = data.get("token")
    platform = data.get("platform", "android")
    if not is_expo_push_token(token):
        raise ApiError(422, "validation_failed", "Not an Expo push token", {"fields": {"token": "invalid_token"}})
    if platform != "android":
        raise ApiError(422, "validation_failed", "Only Android is supported", {"fields": {"platform": "unsupported"}})
    now = utcnow()
    record = PushToken.query.filter_by(token=token).first()
    if record is None:
        record = PushToken(token=token, user_id=g.user.id, platform=platform, created_at=now)
        db.session.add(record)
    # The same installation may switch accounts; the token always belongs to the latest signed-in user.
    record.user_id = g.user.id
    record.updated_at = now
    record.disabled_at = None
    record.last_error = None
    db.session.commit()
    return ok({"registered": True}, 201)


@bp.delete("/push-tokens")
@require_auth()
def unregister_push_token():
    data = json_body()
    record = PushToken.query.filter_by(token=data.get("token"), user_id=g.user.id).first()
    if record is not None and record.disabled_at is None:
        record.disabled_at = utcnow()
        db.session.commit()
    return ok({"unregistered": record is not None})
