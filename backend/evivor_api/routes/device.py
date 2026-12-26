import math
from datetime import timedelta

from flask import Blueprint, g

from ..alerts import create_alert, record_push_retry, retry_pending_push
from ..baseline import (
    BATCH_CONFLICT,
    BATCH_DUPLICATE,
    active_session,
    expire_stale_sessions,
    payload_fingerprint,
    record_batch_once,
)
from ..errors import ApiError
from ..extensions import db
from ..models import (
    ALERT_FALL,
    ALERT_SOS,
    BASELINE_SESSION_ACTIVE,
    BASELINE_SESSION_EXPIRED,
    BaselineSession,
    Device,
    ElderProfile,
    LOCATION_STALE_AFTER_SECONDS,
    MAX_TRUSTED_LOCATION_ACCURACY_M,
    VitalReading,
)
from ..responses import ok
from ..security import require_device
from ..serializers import UNITS, alert, baseline_session, device, device_baseline_session
from ..timeutil import iso, parse_iso, utcnow
from ..validation import FieldErrors, json_body

bp = Blueprint("device", __name__, url_prefix="/api/v1/device")

MAX_READINGS_PER_HEARTBEAT = 120
_RANGES = {
    "heart_rate_bpm": (20, 250, int),
    "spo2_percent": (50, 100, int),
    "body_temperature_c": (-55.0, 125.0, float),
}

# Personal-baseline ingestion. Each sample is one MPU6050 frame: accelerometer in g,
# gyroscope in degrees/second. Bounds are deliberately wide sanity checks only.
MAX_SAMPLES_PER_BATCH = 500
_WINDOW_CHANNELS = ("ax", "ay", "az", "gx", "gy", "gz")
_WINDOW_RANGES = {
    "ax": (-20.0, 20.0),
    "ay": (-20.0, 20.0),
    "az": (-20.0, 20.0),
    "gx": (-4000.0, 4000.0),
    "gy": (-4000.0, 4000.0),
    "gz": (-4000.0, 4000.0),
}


def _timestamp(value, field: str, errors: FieldErrors, now):
    if value is None:
        return now
    try:
        parsed = parse_iso(value) if isinstance(value, str) else None
    except ValueError:
        parsed = None
    if parsed is None:
        errors.add(field, "invalid_timestamp")
        return None
    if parsed > now + timedelta(minutes=5) or parsed < now - timedelta(days=7):
        errors.add(field, "out_of_range")
        return None
    return parsed


def _number(value, name: str, errors: FieldErrors, field: str):
    if value is None:
        return None
    low, high, kind = _RANGES[name]
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        errors.add(field, "must_be_number")
        return None
    if kind is int and not float(value).is_integer():
        errors.add(field, "must_be_integer")
        return None
    if not low <= value <= high:
        errors.add(field, "out_of_range")
        return None
    return kind(value)


def _mark_seen(dev: Device, now) -> None:
    dev.last_seen_at = now
    dev.status = "online"


@bp.post("/heartbeat")
@require_device
def heartbeat():
    data = json_body()
    dev: Device = g.device
    now = utcnow()
    errors = FieldErrors()

    battery = data.get("battery_percent")
    if battery is not None and (isinstance(battery, bool) or not isinstance(battery, int) or not 0 <= battery <= 100):
        errors.add("battery_percent", "out_of_range")
    firmware = data.get("firmware_version")
    if firmware is not None and (not isinstance(firmware, str) or len(firmware) > 40):
        errors.add("firmware_version", "invalid")

    raw_readings = data.get("readings") or []
    if not isinstance(raw_readings, list) or len(raw_readings) > MAX_READINGS_PER_HEARTBEAT:
        errors.add("readings", "invalid_list")
        raw_readings = []
    readings = []
    for index, item in enumerate(raw_readings):
        prefix = f"readings[{index}]"
        if not isinstance(item, dict):
            errors.add(prefix, "must_be_object")
            continue
        values = {name: _number(item.get(name), name, errors, f"{prefix}.{name}") for name in _RANGES}
        recorded_at = _timestamp(item.get("recorded_at"), f"{prefix}.recorded_at", errors, now)
        if all(v is None for v in values.values()):
            errors.add(prefix, "no_values")
            continue
        if dev.elder_user_id is not None:
            readings.append(
                VitalReading(
                    elder_user_id=dev.elder_user_id,
                    device_id=dev.id,
                    recorded_at=recorded_at,
                    source="device",
                    **values,
                )
            )
    errors.raise_if_any()

    if battery is not None:
        dev.battery_percent = battery
    if firmware:
        dev.firmware_version = firmware
    _mark_seen(dev, now)
    db.session.add_all(readings)
    db.session.commit()
    return ok(
        {
            "device": device(dev),
            "accepted_readings": len(readings),
            "ignored_readings": len(raw_readings) if dev.elder_user_id is None else 0,
            "units": UNITS,
            "server_time": iso(now),
        }
    )


def _elder_latest_location(elder_id: str, now) -> dict | None:
    """Return a trustworthy snapshot from this device's associated Elder only."""
    profile = db.session.get(ElderProfile, elder_id)
    if profile is None or profile.location_lat is None or profile.location_lon is None:
        return None
    latitude, longitude = profile.location_lat, profile.location_lon
    if (
        not math.isfinite(latitude)
        or not math.isfinite(longitude)
        or not -90 <= latitude <= 90
        or not -180 <= longitude <= 180
    ):
        return None
    accuracy = profile.location_accuracy_m
    if accuracy is not None and (
        not math.isfinite(accuracy)
        or accuracy < 0
        or accuracy > MAX_TRUSTED_LOCATION_ACCURACY_M
    ):
        return None
    captured_at = profile.location_captured_at
    if captured_at is None:
        return None
    age = (now - captured_at).total_seconds()
    if age < -LOCATION_STALE_AFTER_SECONDS:
        return None
    age_seconds = max(0, int(age))
    stale = age > LOCATION_STALE_AFTER_SECONDS
    source = profile.location_source or "gps"
    if stale:
        source = "last_known"
    return {
        "latitude": latitude,
        "longitude": longitude,
        "accuracy_m": accuracy,
        "captured_at": captured_at.isoformat(),
        "source": source,
        "location_status": "stale" if stale else "fresh",
        "location_age_seconds": age_seconds,
    }


@bp.post("/events")
@require_device
def events():
    data = json_body()
    dev: Device = g.device
    now = utcnow()
    errors = FieldErrors()
    event_type = data.get("type")
    if event_type not in (ALERT_FALL, ALERT_SOS):
        errors.add("type", "must_be_FALL_or_SOS")
    occurred_at = _timestamp(data.get("occurred_at"), "occurred_at", errors, now)
    event_id = data.get("event_id")
    if event_id is not None and (not isinstance(event_id, str) or not 1 <= len(event_id) <= 64):
        errors.add("event_id", "invalid")
    errors.raise_if_any()

    _mark_seen(dev, now)
    db.session.commit()
    if dev.elder_user_id is None:
        raise ApiError(409, "device_unassigned", "This wearable is not paired with an Elder")

    # Attach the elder's latest available location to FALL alerts so caregivers
    # can see where the elder was when the fall candidate was detected. A missing
    # or stale location never blocks alert delivery.
    location = None
    if event_type == ALERT_FALL:
        location = _elder_latest_location(dev.elder_user_id, now)

    created_alert, created, push = create_alert(
        elder_id=dev.elder_user_id,
        alert_type=event_type,
        source="device",
        occurred_at=occurred_at,
        device_id=dev.id,
        client_event_id=event_id,
        location=location,
    )
    if not created:
        if created_alert.elder_user_id != dev.elder_user_id:
            raise ApiError(409, "event_id_conflict", "This event ID belongs to a different Elder association")
        if created_alert.push_retry_pending:
            push = retry_pending_push(created_alert)
            return ok(
                {
                    "alert": alert(created_alert),
                    "duplicate": True,
                    "notification": push.as_dict(),
                },
                503 if created_alert.push_retry_pending else 200,
            )
        return ok({"alert": alert(created_alert), "duplicate": True, "notification": None})

    record_push_retry(created_alert, push)
    return ok(
        {
            "alert": alert(created_alert),
            "duplicate": False,
            "notification": push.as_dict() if push else None,
        },
        503 if created_alert.push_retry_pending else 201,
    )


def _imu_number(value, name: str, errors: FieldErrors, field: str):
    if value is None:
        errors.add(field, "required")
        return None
    low, high = _WINDOW_RANGES[name]
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        errors.add(field, "must_be_number")
        return None
    if not low <= value <= high:
        errors.add(field, "out_of_range")
        return None
    return float(value)


def _sample(item, index: int, errors: FieldErrors):
    prefix = f"samples[{index}]"
    if not isinstance(item, dict):
        errors.add(prefix, "must_be_object")
        return None
    values = {name: _imu_number(item.get(name), name, errors, f"{prefix}.{name}") for name in _WINDOW_CHANNELS}
    if any(value is None for value in values.values()):
        return None
    return values


@bp.get("/baseline/session")
@require_device
def baseline_session_discovery():
    """Tell the authenticated wearable which calibration session is active for its elder.

    Sessions are expired first so a stale window is never reported as active. The device
    only ever sees the session bound to its own device id; another elder's session, or a
    session owned by a different device, is reported as inactive.
    """
    dev: Device = g.device
    if dev.elder_user_id is None:
        return ok({"active": False, "session": None, "server_time": iso(utcnow())})
    expire_stale_sessions(dev.elder_user_id)
    session = active_session(dev.elder_user_id)
    server_time = iso(utcnow())
    if session is None or session.device_id != dev.id:
        return ok({"active": False, "session": None, "server_time": server_time})
    return ok(
        {
            "active": True,
            "session": device_baseline_session(session),
            "server_time": server_time,
        }
    )


@bp.post("/baseline/samples")
@require_device
def baseline_samples():
    """Accept genuine wearable samples for the elder's active calibration session.

    Raw samples are folded into aggregate statistics and are never stored. Each upload
    carries a ``batch_id``; a retry of the same batch (same payload) is recognised and
    not counted twice, while reusing a batch id with different content is rejected.
    Falls and alerting are untouched: this endpoint cannot create, change, or suppress
    an alert.
    """
    data = json_body()
    dev: Device = g.device
    now = utcnow()
    if dev.elder_user_id is None:
        raise ApiError(409, "device_unassigned", "This wearable is not paired with an Elder")

    session_id = data.get("session_id")
    session = db.session.get(BaselineSession, session_id) if isinstance(session_id, str) else None
    if session is None or session.elder_user_id != dev.elder_user_id:
        raise ApiError(404, "baseline_session_not_found", "Baseline session not found")
    if session.status != BASELINE_SESSION_ACTIVE:
        raise ApiError(409, "baseline_session_not_active", "Baseline session is not active")
    if session.expires_at <= now:
        session.status = BASELINE_SESSION_EXPIRED
        db.session.commit()
        raise ApiError(409, "baseline_session_expired", "Baseline session has expired")

    errors = FieldErrors()
    batch_id = data.get("batch_id")
    if not isinstance(batch_id, str) or not batch_id.strip():
        errors.add("batch_id", "required")
    elif len(batch_id.strip()) > 64:
        errors.add("batch_id", "invalid")
    else:
        batch_id = batch_id.strip()

    if data.get("activity") != session.activity:
        errors.add("activity", "activity_mismatch")

    raw = data.get("samples") or []
    if not isinstance(raw, list) or not raw or len(raw) > MAX_SAMPLES_PER_BATCH:
        errors.add("samples", "invalid_list")
        raw = []
    samples = []
    for index, item in enumerate(raw):
        sample = _sample(item, index, errors)
        if sample is not None:
            samples.append(sample)
    errors.raise_if_any()

    _mark_seen(dev, now)
    outcome, accepted = record_batch_once(session, batch_id, payload_fingerprint(session.activity, samples), samples)
    if outcome == BATCH_CONFLICT:
        db.session.rollback()
        raise ApiError(409, "baseline_batch_conflict", "Batch id was already used with different content")
    db.session.commit()
    return ok(
        {
            "accepted_samples": accepted,
            "received_samples": session.received_samples,
            "duplicate": outcome == BATCH_DUPLICATE,
            "session": baseline_session(session),
        }
    )
