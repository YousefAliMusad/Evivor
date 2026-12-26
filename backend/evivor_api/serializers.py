from .models import (
    LOCATION_STALE_AFTER_SECONDS,
    Alert,
    BaselineProfile,
    BaselineSession,
    CaregiverLink,
    Device,
    ElderProfile,
    PairingInvitation,
    User,
    VitalReading,
)
from flask import current_app

from .timeutil import iso, utcnow


def account(user: User) -> dict:
    return {
        "id": user.id,
        "role": user.role,
        "full_name": user.full_name,
        "phone": user.phone,
        "email": user.email,
        "created_at": iso(user.created_at),
    }


def elder_profile(user: User) -> dict:
    profile: ElderProfile | None = user.elder_profile
    data = {
        "id": user.id,
        "full_name": user.full_name,
        "phone": user.phone,
        "age_years": None,
        "date_of_birth": None,
        "blood_type": None,
        "allergies": None,
        "chronic_conditions": None,
        "medical_notes": None,
        "emergency_contact": None,
    }
    if profile is not None:
        data.update(
            {
                "age_years": profile.current_age(utcnow().date()),
                "date_of_birth": profile.date_of_birth.isoformat() if profile.date_of_birth else None,
                "blood_type": profile.blood_type,
                "allergies": profile.allergies,
                "chronic_conditions": profile.chronic_conditions,
                "medical_notes": profile.medical_notes,
                "emergency_contact": (
                    {"name": profile.emergency_contact_name, "phone": profile.emergency_contact_phone}
                    if profile.emergency_contact_name or profile.emergency_contact_phone
                    else None
                ),
                "location": _elder_location(profile),
            }
        )
    return data


def _elder_location(profile: ElderProfile) -> dict | None:
    if profile.location_lat is None or profile.location_lon is None:
        return None
    return {
        "latitude": profile.location_lat,
        "longitude": profile.location_lon,
        "accuracy_m": profile.location_accuracy_m,
        "captured_at": iso(profile.location_captured_at) if profile.location_captured_at else None,
        "source": profile.location_source or "gps",
    }


def caregiver_member(link: CaregiverLink) -> dict:
    return {
        "id": link.caregiver.id,
        "full_name": link.caregiver.full_name,
        "phone": link.caregiver.phone,
        "linked_at": iso(link.linked_at),
    }


def device(item: Device | None) -> dict | None:
    if item is None:
        return None
    status = item.status
    if status == "online" and item.last_seen_at is not None:
        threshold = int(current_app.config.get("DEVICE_OFFLINE_AFTER_SECONDS", 300))
        if (utcnow() - item.last_seen_at).total_seconds() > threshold:
            status = "offline"
    return {
        "id": item.id,
        "serial": item.serial,
        "display_name": item.display_name,
        "model": item.model,
        "firmware_version": item.firmware_version,
        "battery_percent": item.battery_percent,
        "status": status,
        "last_seen_at": iso(item.last_seen_at),
    }


def reading(item: VitalReading) -> dict:
    return {
        "id": item.id,
        "recorded_at": iso(item.recorded_at),
        "heart_rate_bpm": item.heart_rate_bpm,
        "spo2_percent": item.spo2_percent,
        "body_temperature_c": item.body_temperature_c,
        "source": item.source,
    }


def alert_location(item: Alert) -> dict | None:
    if item.location_lat is None or item.location_lon is None:
        return None
    source = item.location_source or "gps"
    status, age_seconds = _alert_location_metadata(item)
    return {
        "latitude": item.location_lat,
        "longitude": item.location_lon,
        "accuracy_m": item.location_accuracy_m,
        "captured_at": iso(item.location_captured_at),
        "source": source,
        "location_status": status,
        "location_age_seconds": age_seconds,
        "is_approximate": source != "gps" or status == "stale",
    }


def _alert_location_metadata(item: Alert) -> tuple[str, int | None]:
    if item.location_lat is None or item.location_lon is None:
        return "unavailable", None
    status = item.location_status
    age_seconds = item.location_age_seconds
    if item.location_captured_at is not None and (status is None or age_seconds is None):
        age_seconds = max(0, int((item.created_at - item.location_captured_at).total_seconds()))
        status = "fresh" if age_seconds <= LOCATION_STALE_AFTER_SECONDS else "stale"
    return status or "unavailable", age_seconds


def alert(item: Alert) -> dict:
    location_status, location_age_seconds = _alert_location_metadata(item)
    return {
        "id": item.id,
        "elder_id": item.elder_user_id,
        "device_id": item.device_id,
        "type": item.type,
        "source": item.source,
        "status": "acknowledged" if item.acknowledged_at else "active",
        "occurred_at": iso(item.occurred_at),
        "created_at": iso(item.created_at),
        "location_status": location_status,
        "location_age_seconds": location_age_seconds,
        "location": alert_location(item),
        # Acknowledgement records who saw the alert; it does not mean the situation is resolved.
        "acknowledgement": (
            {
                "acknowledged_at": iso(item.acknowledged_at),
                "caregiver_id": item.acknowledged_by_user_id,
                "caregiver_name": item.acknowledged_by.full_name if item.acknowledged_by else None,
            }
            if item.acknowledged_at
            else None
        ),
    }


def invitation_status(item: PairingInvitation, now) -> dict:
    status = item.status
    if status == "active" and item.expires_at <= now:
        status = "expired"
    return {
        "id": item.id,
        "status": status,
        "created_at": iso(item.created_at),
        "expires_at": iso(item.expires_at),
        "consumed_at": iso(item.consumed_at),
        "consumed_by": (
            {"id": item.consumed_by.id, "full_name": item.consumed_by.full_name} if item.consumed_by else None
        ),
    }


UNITS = {
    "heart_rate_bpm": "beats_per_minute",
    "spo2_percent": "percent",
    "body_temperature_c": "degrees_celsius",
    "battery_percent": "percent",
}


def baseline_session(item: BaselineSession) -> dict:
    return {
        "id": item.id,
        "elder_id": item.elder_user_id,
        "activity": item.activity,
        "status": item.status,
        "target_samples": item.target_samples,
        "received_samples": item.received_samples,
        "consent_version": item.consent_version,
        "created_at": iso(item.created_at),
        "started_at": iso(item.started_at),
        "expires_at": iso(item.expires_at),
        "completed_at": iso(item.completed_at),
    }


def device_baseline_session(item: BaselineSession) -> dict:
    """Minimal session view for the authenticated wearable.

    Only the fields a device needs to upload samples are exposed; no account, consent
    or ownership data is included.
    """
    return {
        "session_id": item.id,
        "activity": item.activity,
        "target_samples": item.target_samples,
        "received_samples": item.received_samples,
        "expires_at": iso(item.expires_at),
    }


def baseline_profile(item: BaselineProfile) -> dict:
    # Only aggregate statistics are exposed; raw sensor samples are never stored.
    return {
        "id": item.id,
        "elder_id": item.elder_user_id,
        "version": item.version,
        "status": item.status,
        "activity": item.activity,
        "samples_used": item.samples_used,
        "algorithm_version": item.algorithm_version,
        "computed_at": iso(item.computed_at),
        "summary": item.stats_json,
    }
