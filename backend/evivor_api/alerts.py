import json
from datetime import datetime, timedelta

from flask import current_app
from sqlalchemy import update
from sqlalchemy.exc import IntegrityError

from .extensions import db
from .models import (
    ALERT_DEVICE_OFFLINE,
    LOCATION_STALE_AFTER_SECONDS,
    Alert,
    Device,
)
from .push import FanoutResult, notify_caregivers
from .timeutil import parse_iso, utcnow


def create_alert(
    *,
    elder_id: str,
    alert_type: str,
    source: str,
    occurred_at: datetime | None = None,
    device_id: str | None = None,
    client_event_id: str | None = None,
    location: dict | None = None,
) -> tuple[Alert, bool, FanoutResult | None]:
    """Persist first, then push. Returns (alert, created, push_result).

    A repeated (device, client_event_id) returns the original alert without a second push.
    ``location`` is optional; when the app could not obtain a fix it stays None.
    """
    if client_event_id and device_id:
        existing = Alert.query.filter_by(device_id=device_id, client_event_id=client_event_id).first()
        if existing is not None:
            return existing, False, None

    now = utcnow()
    captured_at = (
        parse_iso(location["captured_at"])
        if location and isinstance(location.get("captured_at"), str)
        else (location.get("captured_at") if location else None)
    )
    location_age_seconds = None
    location_status = "unavailable"
    if location:
        if captured_at is None:
            captured_at = now
        location_age_seconds = max(0, int((now - captured_at).total_seconds()))
        location_status = (
            "fresh"
            if (now - captured_at).total_seconds() <= LOCATION_STALE_AFTER_SECONDS
            else "stale"
        )
        if location.get("location_status") == "unavailable":
            location_status = "unavailable"
            location_age_seconds = None

    alert = Alert(
        elder_user_id=elder_id,
        device_id=device_id,
        type=alert_type,
        source=source,
        client_event_id=client_event_id,
        occurred_at=occurred_at or now,
        created_at=now,
        location_lat=location["latitude"] if location else None,
        location_lon=location["longitude"] if location else None,
        location_accuracy_m=location["accuracy_m"] if location else None,
        location_captured_at=captured_at,
        location_source=location["source"] if location else None,
        location_status=location_status,
        location_age_seconds=location_age_seconds,
    )
    db.session.add(alert)
    try:
        db.session.commit()
    except IntegrityError:
        db.session.rollback()
        existing = Alert.query.filter_by(device_id=device_id, client_event_id=client_event_id).first()
        if existing is None:
            raise
        return existing, False, None
    return alert, True, notify_caregivers(alert)


def record_push_retry(alert: Alert, result: FanoutResult | None) -> None:
    failed_ids = sorted(set(result.failed_token_ids)) if result else []
    alert.push_retry_pending = bool(failed_ids)
    alert.push_retry_token_ids = json.dumps(failed_ids) if failed_ids else None
    db.session.commit()


def retry_pending_push(alert: Alert) -> FanoutResult:
    if not alert.push_retry_pending:
        return FanoutResult()
    token_ids = json.loads(alert.push_retry_token_ids or "[]")
    if not isinstance(token_ids, list) or any(not isinstance(token_id, str) for token_id in token_ids):
        raise RuntimeError("Stored push retry token list is invalid.")
    result = notify_caregivers(alert, token_ids=token_ids)
    record_push_retry(alert, result)
    return result


def detect_offline_devices(now: datetime | None = None) -> list[Alert]:
    """Mark devices offline after the heartbeat timeout and raise one DEVICE_OFFLINE alert per transition."""
    now = now or utcnow()
    cutoff = now - timedelta(seconds=current_app.config["DEVICE_OFFLINE_AFTER_SECONDS"])
    candidates = Device.query.filter(
        Device.status == "online",
        Device.last_seen_at < cutoff,
    ).all()
    alerts: list[Alert] = []
    for device in candidates:
        # Conditional update: if a concurrent monitor or heartbeat changed the row first, skip it.
        result = db.session.execute(
            update(Device)
            .where(Device.id == device.id, Device.status == "online", Device.last_seen_at < cutoff)
            .values(status="offline")
        )
        if result.rowcount != 1:
            db.session.rollback()
            continue
        db.session.commit()
        if device.elder_user_id is None:
            continue
        alert, _, _ = create_alert(
            elder_id=device.elder_user_id,
            alert_type=ALERT_DEVICE_OFFLINE,
            source="server",
            occurred_at=now,
            device_id=device.id,
        )
        alerts.append(alert)
    return alerts
