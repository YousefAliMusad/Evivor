import secrets

import pytest

from conftest import link, register

from evivor_api.extensions import db
from evivor_api.models import Alert, Device, VitalReading
from evivor_api.security import sha256_hex


@pytest.fixture
def wearable(app, client):
    elder = register(client, "elder")
    caregiver = register(client, "caregiver")
    link(client, elder, caregiver)
    key = secrets.token_urlsafe(24)
    with app.app_context():
        db.session.add(Device(elder_user_id=elder["id"], serial="EVV-0001", api_key_hash=sha256_hex(key)))
        db.session.commit()
    return elder, caregiver, {"Authorization": f"Device {key}"}


def test_device_auth_required(client, wearable):
    assert client.post("/api/v1/device/heartbeat", json={}).status_code == 401
    assert client.post("/api/v1/device/heartbeat", json={}, headers={"Authorization": "Device wrong"}).status_code == 401
    elder, _, _ = wearable
    assert client.post("/api/v1/device/events", json={"type": "FALL"}, headers=elder["headers"]).status_code == 401


def test_heartbeat_stores_readings_with_units(app, client, wearable):
    elder, caregiver, headers = wearable
    response = client.post(
        "/api/v1/device/heartbeat",
        json={
            "battery_percent": 64,
            "firmware_version": "0.1.0",
            "readings": [
                {"recorded_at": "2026-11-21T08:58:00Z", "heart_rate_bpm": 76, "spo2_percent": 97},
                {"body_temperature_c": 36.6},
            ],
        },
        headers=headers,
    )
    assert response.status_code == 200
    body = response.get_json()["data"]
    assert body["accepted_readings"] == 2
    assert body["device"]["status"] == "online"
    assert body["device"]["battery_percent"] == 64
    assert body["units"]["spo2_percent"] == "percent"

    readings = client.get(f"/api/v1/readings?elder_id={elder['id']}", headers=caregiver["headers"]).get_json()["data"]
    assert [r["recorded_at"] for r in readings["readings"]] == ["2026-11-21T08:58:00Z", "2026-11-21T09:00:00Z"]
    assert all(r["source"] == "device" for r in readings["readings"])


def test_raw_temperature_outside_old_body_range_is_retained(app, client, wearable):
    elder, _, headers = wearable
    response = client.post(
        "/api/v1/device/heartbeat",
        json={"readings": [{"body_temperature_c": 22.0}]},
        headers=headers,
    )
    assert response.status_code == 200, response.get_json()
    readings = client.get(
        f"/api/v1/readings?elder_id={elder['id']}",
        headers=wearable[1]["headers"],
    ).get_json()["data"]["readings"]
    assert readings[0]["body_temperature_c"] == 22.0


def test_heartbeat_validation(app, client, wearable):
    _, _, headers = wearable
    response = client.post(
        "/api/v1/device/heartbeat",
        json={
            "battery_percent": 140,
            "readings": [
                {"heart_rate_bpm": 900},
                {"recorded_at": "2026-11-21T08:58:00"},
                {},
                {"body_temperature_c": 125.01},
            ],
        },
        headers=headers,
    )
    assert response.status_code == 422
    fields = response.get_json()["error"]["details"]["fields"]
    assert fields["battery_percent"] == "out_of_range"
    assert fields["readings[0].heart_rate_bpm"] == "out_of_range"
    assert fields["readings[1].recorded_at"] == "invalid_timestamp"
    assert fields["readings[2]"] == "no_values"
    assert fields["readings[3].body_temperature_c"] == "out_of_range"
    with app.app_context():
        assert VitalReading.query.count() == 0


def test_unassigned_wearable_authenticates_heartbeats_without_orphaning_data(app, client):
    key = "preserved-unassigned-key"
    with app.app_context():
        db.session.add(
            Device(
                elder_user_id=None,
                serial="EVV-DEMO-01",
                api_key_hash=sha256_hex(key),
            )
        )
        db.session.commit()
    headers = {"Authorization": f"Device {key}"}

    heartbeat = client.post(
        "/api/v1/device/heartbeat",
        json={
            "battery_percent": 70,
            "readings": [{"heart_rate_bpm": 76, "recorded_at": "2026-11-21T09:00:00Z"}],
        },
        headers=headers,
    )
    assert heartbeat.status_code == 200
    assert heartbeat.get_json()["data"]["accepted_readings"] == 0
    assert heartbeat.get_json()["data"]["ignored_readings"] == 1

    baseline = client.get("/api/v1/device/baseline/session", headers=headers)
    assert baseline.status_code == 200
    assert baseline.get_json()["data"]["active"] is False

    event = client.post(
        "/api/v1/device/events",
        json={"type": "FALL", "event_id": "unassigned-test"},
        headers=headers,
    )
    assert event.status_code == 409
    assert event.get_json()["error"]["code"] == "device_unassigned"
    with app.app_context():
        device = Device.query.filter_by(serial="EVV-DEMO-01").one()
        assert device.elder_user_id is None
        assert device.api_key_hash == sha256_hex(key)
        assert device.status == "online"
        assert VitalReading.query.count() == 0
        assert Alert.query.count() == 0


def test_fall_event_creates_persisted_alert_and_is_idempotent(app, client, wearable, push):
    elder, caregiver, headers = wearable
    client.post(
        "/api/v1/push-tokens", json={"token": "ExponentPushToken[device-test-token]"}, headers=caregiver["headers"]
    )
    first = client.post(
        "/api/v1/device/events",
        json={"type": "FALL", "occurred_at": "2026-11-21T08:59:30Z", "event_id": "boot3-17"},
        headers=headers,
    )
    assert first.status_code == 201
    alert = first.get_json()["data"]["alert"]
    assert alert["type"] == "FALL"
    assert alert["source"] == "device"
    assert alert["status"] == "active"
    assert alert["occurred_at"] == "2026-11-21T08:59:30Z"

    retry = client.post(
        "/api/v1/device/events",
        json={"type": "FALL", "occurred_at": "2026-11-21T08:59:30Z", "event_id": "boot3-17"},
        headers=headers,
    )
    assert retry.status_code == 200
    assert retry.get_json()["data"]["duplicate"] is True
    assert retry.get_json()["data"]["alert"]["id"] == alert["id"]
    with app.app_context():
        assert Alert.query.count() == 1
    assert len(push.sent) == 1

    listed = client.get(f"/api/v1/alerts?elder_id={elder['id']}", headers=caregiver["headers"]).get_json()["data"]["alerts"]
    assert [a["id"] for a in listed] == [alert["id"]]


def test_event_validation(client, wearable):
    _, _, headers = wearable
    assert client.post("/api/v1/device/events", json={"type": "DEVICE_OFFLINE"}, headers=headers).status_code == 422
    future = client.post("/api/v1/device/events", json={"type": "SOS", "occurred_at": "2026-11-22T09:00:00Z"}, headers=headers)
    assert future.status_code == 422


def test_health(client):
    response = client.get("/health")
    assert response.status_code == 200
    assert response.get_json()["data"]["status"] == "ok"
