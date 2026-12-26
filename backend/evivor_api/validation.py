import re
from datetime import date, datetime, timezone

from flask import request

from .errors import ApiError
from .models import BLOOD_TYPES

LOCATION_SOURCES = ("gps", "last_known")

_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
_PHONE_CHARS_RE = re.compile(r"[\s\-().]")


def json_body() -> dict:
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        raise ApiError(400, "invalid_json", "Request body must be a JSON object")
    return data


class FieldErrors:
    def __init__(self):
        self.errors: dict[str, str] = {}

    def add(self, field: str, message: str) -> None:
        self.errors.setdefault(field, message)

    def raise_if_any(self) -> None:
        if self.errors:
            raise ApiError(422, "validation_failed", "Some fields are invalid", {"fields": self.errors})


def normalize_phone(raw) -> str | None:
    """Canonical +<country><number>. Egyptian local mobile numbers (01XXXXXXXXX) become +201XXXXXXXXX."""
    if not isinstance(raw, str):
        return None
    value = _PHONE_CHARS_RE.sub("", raw.strip())
    if value.startswith("00"):
        value = "+" + value[2:]
    if re.fullmatch(r"01\d{9}", value):
        value = "+20" + value[1:]
    if not re.fullmatch(r"\+\d{8,15}", value):
        return None
    return value


def text_field(data: dict, name: str, errors: FieldErrors, *, required: bool, min_len: int = 1, max_len: int = 500):
    value = data.get(name)
    if value is None or (isinstance(value, str) and not value.strip()):
        if required:
            errors.add(name, "required")
        return None
    if not isinstance(value, str):
        errors.add(name, "must_be_text")
        return None
    value = value.strip()
    if len(value) < min_len:
        errors.add(name, "too_short")
    elif len(value) > max_len:
        errors.add(name, "too_long")
    return value


def password_field(data: dict, errors: FieldErrors, *, min_len: int) -> str | None:
    value = data.get("password")
    if not isinstance(value, str) or not value:
        errors.add("password", "required")
        return None
    if len(value) < min_len:
        errors.add("password", "too_short")
    elif len(value) > 128:
        errors.add("password", "too_long")
    return value


def phone_field(data: dict, name: str, errors: FieldErrors, *, required: bool) -> str | None:
    raw = data.get(name)
    if raw in (None, ""):
        if required:
            errors.add(name, "required")
        return None
    phone = normalize_phone(raw)
    if phone is None:
        errors.add(name, "invalid_phone")
    return phone


def email_field(data: dict, errors: FieldErrors) -> str | None:
    value = text_field(data, "email", errors, required=False, max_len=254)
    if value is not None and not _EMAIL_RE.match(value):
        errors.add("email", "invalid_email")
    return value.lower() if value else None


def _parse_captured_at(raw, errors: FieldErrors) -> datetime | None:
    if raw in (None, ""):
        return None
    if not isinstance(raw, str):
        errors.add("location.captured_at", "invalid_timestamp")
        return None
    try:
        parsed = datetime.fromisoformat(raw.replace("Z", "+00:00"))
    except ValueError:
        errors.add("location.captured_at", "invalid_timestamp")
        return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed


def sos_location(data: dict, errors: FieldErrors) -> dict | None:
    """Optional device fix attached to an SOS. Absent means the app had no location; it is never invented."""
    raw = data.get("location")
    if raw in (None, ""):
        return None
    if not isinstance(raw, dict):
        errors.add("location", "must_be_object")
        return None

    latitude = raw.get("latitude")
    longitude = raw.get("longitude")
    accuracy = raw.get("accuracy_m")
    source = raw.get("source", "gps")

    if isinstance(latitude, bool) or not isinstance(latitude, (int, float)) or not -90 <= latitude <= 90:
        errors.add("location.latitude", "invalid_latitude")
    if isinstance(longitude, bool) or not isinstance(longitude, (int, float)) or not -180 <= longitude <= 180:
        errors.add("location.longitude", "invalid_longitude")
    if accuracy is not None and (
        isinstance(accuracy, bool) or not isinstance(accuracy, (int, float)) or accuracy < 0
    ):
        errors.add("location.accuracy_m", "invalid_accuracy")
    if source not in LOCATION_SOURCES:
        errors.add("location.source", "invalid_source")
    captured_at = _parse_captured_at(raw.get("captured_at"), errors)
    if "location.latitude" in errors.errors or "location.longitude" in errors.errors:
        return None
    return {
        "latitude": float(latitude),
        "longitude": float(longitude),
        "accuracy_m": float(accuracy) if accuracy is not None else None,
        "captured_at": captured_at,
        "source": source,
    }


def elder_profile_fields(data: dict, errors: FieldErrors, today: date) -> dict:
    profile = data.get("profile") or {}
    if not isinstance(profile, dict):
        errors.add("profile", "must_be_object")
        return {}

    result: dict = {}
    dob_raw = profile.get("date_of_birth")
    if dob_raw:
        try:
            dob = date.fromisoformat(dob_raw) if isinstance(dob_raw, str) else None
        except ValueError:
            dob = None
        if dob is None or dob > today or dob.year < 1900:
            errors.add("profile.date_of_birth", "invalid_date")
        else:
            result["date_of_birth"] = dob

    age = profile.get("age_years")
    if age not in (None, ""):
        if isinstance(age, bool) or not isinstance(age, int) or not 0 < age < 130:
            errors.add("profile.age_years", "invalid_age")
        else:
            result["age_years"] = age

    blood = profile.get("blood_type")
    if blood not in (None, ""):
        if blood not in BLOOD_TYPES:
            errors.add("profile.blood_type", "invalid_blood_type")
        else:
            result["blood_type"] = blood

    for name, limit in (("allergies", 500), ("chronic_conditions", 500), ("medical_notes", 1000)):
        value = text_field(profile, name, errors, required=False, max_len=limit)
        if value:
            result[name] = value

    contact_name = text_field(profile, "emergency_contact_name", errors, required=False, max_len=120)
    if contact_name:
        result["emergency_contact_name"] = contact_name
    contact_phone = phone_field(profile, "emergency_contact_phone", errors, required=False)
    if contact_phone:
        result["emergency_contact_phone"] = contact_phone

    for key in list(errors.errors):
        if key.startswith("emergency_contact") or key in ("allergies", "chronic_conditions", "medical_notes"):
            errors.errors[f"profile.{key}"] = errors.errors.pop(key)
    return result
