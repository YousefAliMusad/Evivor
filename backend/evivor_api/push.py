"""Expo Push Service gateway.

Delivery is best-effort: Expo accepting a message (an "ok" ticket) does not mean the phone displayed it.
"""

import json
import logging
import urllib.error
import urllib.request
from dataclasses import dataclass, field
from typing import Protocol

from flask import current_app

from .extensions import db
from .models import ALERT_DEVICE_OFFLINE, ALERT_FALL, ALERT_SOS, Alert, PushToken, User
from .access import active_links_for_elder
from .timeutil import iso, utcnow

log = logging.getLogger(__name__)

EXPO_TOKEN_PREFIXES = ("ExponentPushToken[", "ExpoPushToken[")
# Channel settings (importance, sound, vibration) are fixed when Android creates a channel.
# Bump the id whenever those must change; the app creates and requests permission on it.
ANDROID_CHANNEL_ID = "evivor-emergency-v2"
_BATCH_SIZE = 100


def is_expo_push_token(token: str) -> bool:
    return isinstance(token, str) and token.startswith(EXPO_TOKEN_PREFIXES) and token.endswith("]") and len(token) < 255


@dataclass
class PushTicket:
    token: str
    ok: bool
    error: str | None = None


class PushGateway(Protocol):
    def send(self, messages: list[dict]) -> list[PushTicket]: ...


class ExpoPushGateway:
    def __init__(self, url: str, access_token: str | None, timeout_seconds: int):
        self.url = url
        self.access_token = access_token
        self.timeout_seconds = timeout_seconds

    def send(self, messages: list[dict]) -> list[PushTicket]:
        tickets: list[PushTicket] = []
        for start in range(0, len(messages), _BATCH_SIZE):
            batch = messages[start : start + _BATCH_SIZE]
            try:
                tickets.extend(self._send_batch(batch))
            except Exception:  # noqa: BLE001 - one failed batch must not drop the others
                log.exception("Expo push batch failed")
                tickets.extend(PushTicket(token=m["to"], ok=False, error="RequestFailed") for m in batch)
        return tickets

    def _send_batch(self, batch: list[dict]) -> list[PushTicket]:
        headers = {"Accept": "application/json", "Content-Type": "application/json"}
        if self.access_token:
            headers["Authorization"] = f"Bearer {self.access_token}"
        req = urllib.request.Request(
            self.url, data=json.dumps(batch).encode("utf-8"), headers=headers, method="POST"
        )
        try:
            with urllib.request.urlopen(req, timeout=self.timeout_seconds) as response:
                payload = json.loads(response.read().decode("utf-8"))
        except (urllib.error.URLError, TimeoutError, ValueError) as exc:
            log.warning("Expo push request failed: %s", exc.__class__.__name__)
            return [PushTicket(token=m["to"], ok=False, error="RequestFailed") for m in batch]

        data = payload.get("data") if isinstance(payload, dict) else None
        if not isinstance(data, list) or len(data) != len(batch):
            return [PushTicket(token=m["to"], ok=False, error="UnexpectedResponse") for m in batch]
        tickets = []
        for message, ticket in zip(batch, data):
            if ticket.get("status") == "ok":
                tickets.append(PushTicket(token=message["to"], ok=True))
            else:
                details = ticket.get("details") or {}
                tickets.append(PushTicket(token=message["to"], ok=False, error=details.get("error") or "Error"))
        return tickets


@dataclass
class FanoutResult:
    caregivers: int = 0
    tokens: int = 0
    accepted: int = 0
    failed: int = 0
    disabled_tokens: list[str] = field(default_factory=list)
    failed_token_ids: list[str] = field(default_factory=list)

    def as_dict(self) -> dict:
        return {
            "caregivers": self.caregivers,
            "tokens": self.tokens,
            "accepted_by_push_service": self.accepted,
            "failed": self.failed,
        }


def gateway() -> PushGateway:
    configured = current_app.config.get("PUSH_GATEWAY")
    if configured is not None:
        return configured
    cfg = current_app.config
    return ExpoPushGateway(cfg["EXPO_PUSH_URL"], cfg["EXPO_ACCESS_TOKEN"], cfg["PUSH_TIMEOUT_SECONDS"])


def _content(alert: Alert, elder: User, location: dict | None = None) -> tuple[str, str]:
    # Lock-screen safe: no readings or medical details, only the alert kind and the elder's first name.
    first_name = elder.full_name.split()[0]
    if alert.type == ALERT_FALL:
        if location:
            location_label = (
                "The latest location is attached."
                if location.get("location_status") == "fresh"
                and location.get("source") == "gps"
                else "The last known location is attached."
            )
        else:
            location_label = "Location unavailable."
        return (
            "DANGER — Possible Fall Detected",
            f"Possible fall detected for {first_name}. {location_label} Open EVIVor for details.",
        )
    if alert.type == ALERT_SOS:
        return "طلب مساعدة", f"وصل طلب مساعدة من {first_name}. افتح التطبيق للتفاصيل."
    if alert.type == ALERT_DEVICE_OFFLINE:
        return "السوار مش متصل", f"سوار {first_name} مش متصل دلوقتي. افتح التطبيق للتفاصيل."
    return "تنبيه جديد", "في تنبيه جديد. افتح التطبيق للتفاصيل."


def _alert_location_payload(alert: Alert) -> dict | None:
    if alert.location_lat is None or alert.location_lon is None:
        return None
    return {
        "latitude": alert.location_lat,
        "longitude": alert.location_lon,
        "accuracy_m": alert.location_accuracy_m,
        "captured_at": iso(alert.location_captured_at),
        "source": alert.location_source or "gps",
        "location_status": alert.location_status or "unavailable",
        "location_age_seconds": alert.location_age_seconds,
        "is_approximate": (alert.location_source or "gps") != "gps"
        or alert.location_status == "stale",
    }


def notify_caregivers(alert: Alert, token_ids: list[str] | None = None) -> FanoutResult:
    """Must be called after the alert is committed. Never raises: alert creation must not depend on push."""
    result = FanoutResult()
    tokens: list[PushToken] = []
    try:
        elder = db.session.get(User, alert.elder_user_id)
        caregiver_ids = [link.caregiver_user_id for link in active_links_for_elder(alert.elder_user_id)]
        result.caregivers = len(caregiver_ids)
        if not caregiver_ids:
            return result
        query = PushToken.query.filter(
            PushToken.user_id.in_(caregiver_ids), PushToken.disabled_at.is_(None)
        )
        if token_ids is not None:
            query = query.filter(PushToken.id.in_(token_ids))
        tokens = query.all()
        result.tokens = len(tokens)
        if not tokens:
            return result

        title, body = _content(alert, elder, location=_alert_location_payload(alert))
        messages = []
        for token in tokens:
            data: dict = {
                "alertId": alert.id,
                "elderId": alert.elder_user_id,
                "type": alert.type,
            }
            if alert.type == ALERT_FALL:
                data["eventId"] = alert.client_event_id
                data["deviceId"] = alert.device_id
                data["occurredAt"] = alert.occurred_at.isoformat() if alert.occurred_at else None
                fall_location = _alert_location_payload(alert)
                data["location"] = fall_location or {
                    "latitude": None,
                    "longitude": None,
                    "accuracy_m": None,
                    "captured_at": None,
                    "source": None,
                    "location_status": "unavailable",
                    "location_age_seconds": None,
                }
            messages.append(
                {
                    "to": token.token,
                    "title": title,
                    "body": body,
                    "sound": "default",
                    "priority": "high",
                    "channelId": ANDROID_CHANNEL_ID,
                    "type": alert.type,
                    "data": data,
                }
            )
        tickets = gateway().send(messages)
    except Exception:  # noqa: BLE001 - push failures are logged and reported, never propagated
        log.exception("Push fan-out failed for alert %s", alert.id)
        db.session.rollback()
        result.failed = result.tokens
        result.failed_token_ids = [token.id for token in tokens]
        return result

    by_token = {token.token: token for token in tokens}
    now = utcnow()
    for ticket in tickets:
        if ticket.ok:
            result.accepted += 1
            token = by_token.get(ticket.token)
            if token is not None:
                token.last_error = None
            continue
        result.failed += 1
        token = by_token.get(ticket.token)
        if token is not None:
            result.failed_token_ids.append(token.id)
            token.last_error = (ticket.error or "Error")[:120]
            if ticket.error == "DeviceNotRegistered":
                token.disabled_at = now
                result.disabled_tokens.append(ticket.token)
    try:
        db.session.commit()
    except Exception:  # noqa: BLE001
        log.exception("Could not record push results for alert %s", alert.id)
        db.session.rollback()
    return result
