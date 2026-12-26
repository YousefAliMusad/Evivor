import secrets

from conftest import link, register

from evivor_api.alerts import detect_offline_devices
from evivor_api.extensions import db
from evivor_api.models import Alert, Device, PushToken
from evivor_api.security import sha256_hex

TOKEN_A = "ExponentPushToken[aaaaaaaaaaaaaaaaaaaaaa]"
TOKEN_B = "ExponentPushToken[bbbbbbbbbbbbbbbbbbbbbb]"
TOKEN_C = "ExpoPushToken[cccccccccccccccccccccc]"


def register_token(client, user, token):
    response = client.post("/api/v1/push-tokens", json={"token": token, "platform": "android"}, headers=user["headers"])
    assert response.status_code == 201, response.get_json()


def setup_family(client):
    elder = register(client, "elder", name="فاطمة محمود", profile={"blood_type": "A+"})
    sara, omar = register(client, "caregiver"), register(client, "caregiver")
    link(client, elder, sara)
    link(client, elder, omar)
    register_token(client, sara, TOKEN_A)
    register_token(client, sara, TOKEN_B)  # second installation
    register_token(client, omar, TOKEN_C)
    return elder, sara, omar


def test_push_token_validation(client):
    caregiver = register(client, "caregiver")
    bad = client.post("/api/v1/push-tokens", json={"token": "fcm-raw-token"}, headers=caregiver["headers"])
    assert bad.status_code == 422
    ios = client.post("/api/v1/push-tokens", json={"token": TOKEN_A, "platform": "ios"}, headers=caregiver["headers"])
    assert ios.status_code == 422
    assert client.post("/api/v1/push-tokens", json={"token": TOKEN_A}).status_code == 401


def test_sos_fans_out_to_every_linked_caregiver_installation(app, client, push):
    elder, _, _ = setup_family(client)
    outsider = register(client, "caregiver")
    register_token(client, outsider, "ExponentPushToken[outsider000000000000]")

    response = client.post("/api/v1/elders/me/sos", headers=elder["headers"])
    assert response.status_code == 201
    body = response.get_json()["data"]
    assert body["alert"]["type"] == "SOS"
    assert body["alert"]["source"] == "app"
    assert body["notification"] == {"caregivers": 2, "tokens": 3, "accepted_by_push_service": 3, "failed": 0}

    assert {m["to"] for m in push.sent} == {TOKEN_A, TOKEN_B, TOKEN_C}
    message = push.sent[0]
    assert message["channelId"] == "evivor-emergency-v2"
    assert message["priority"] == "high"
    assert message["data"] == {"alertId": body["alert"]["id"], "elderId": elder["id"], "type": "SOS"}


def test_notification_content_is_private(app, client, push):
    elder, _, _ = setup_family(client)
    with app.app_context():
        device = Device(elder_user_id=elder["id"], serial="SN-1", api_key_hash=sha256_hex("k"))
        db.session.add(device)
        db.session.commit()
    client.post(
        "/api/v1/device/heartbeat",
        json={"readings": [{"heart_rate_bpm": 131, "spo2_percent": 88, "body_temperature_c": 38.9}]},
        headers={"Authorization": "Device k"},
    )
    client.post("/api/v1/device/events", json={"type": "FALL"}, headers={"Authorization": "Device k"})
    assert push.sent
    for message in push.sent:
        text = message["title"] + message["body"]
        for leaked in ("131", "88", "38.9", "A+", "محمود", elder["phone"]):
            assert leaked not in text
        assert {"alertId", "elderId", "type", "eventId", "deviceId", "occurredAt"} <= set(message["data"])
        assert "فاطمة" in message["body"]


def test_invalid_tokens_do_not_break_alert_creation(app, client, push):
    elder, _, _ = setup_family(client)
    push.errors = {TOKEN_A: "DeviceNotRegistered", TOKEN_C: "MessageRateExceeded"}
    response = client.post("/api/v1/elders/me/sos", headers=elder["headers"])
    assert response.status_code == 201
    assert response.get_json()["data"]["notification"]["failed"] == 2
    with app.app_context():
        assert Alert.query.count() == 1
        assert PushToken.query.filter_by(token=TOKEN_A).one().disabled_at is not None
        assert PushToken.query.filter_by(token=TOKEN_C).one().disabled_at is None

    push.sent.clear()
    client.post("/api/v1/elders/me/sos", headers=elder["headers"])
    assert TOKEN_A not in {m["to"] for m in push.sent}


def test_push_service_outage_still_persists_alert(app, client, push):
    elder, _, _ = setup_family(client)
    push.raise_error = RuntimeError("network down")
    response = client.post("/api/v1/elders/me/sos", headers=elder["headers"])
    assert response.status_code == 201
    assert response.get_json()["data"]["notification"]["accepted_by_push_service"] == 0
    with app.app_context():
        assert Alert.query.count() == 1


def test_removed_caregiver_no_longer_notified(client, push):
    elder, sara, _ = setup_family(client)
    client.delete(f"/api/v1/elders/me/caregivers/{sara['id']}", headers=elder["headers"])
    client.post("/api/v1/elders/me/sos", headers=elder["headers"])
    assert {m["to"] for m in push.sent} == {TOKEN_C}


def test_token_moves_to_latest_account_and_logout_disables(app, client, push):
    elder, sara, omar = setup_family(client)
    register_token(client, omar, TOKEN_A)
    with app.app_context():
        assert PushToken.query.filter_by(token=TOKEN_A).one().user_id == omar["id"]
    client.post("/api/v1/auth/logout", json={"push_token": TOKEN_C}, headers=omar["headers"])
    client.post("/api/v1/elders/me/sos", headers=elder["headers"])
    assert {m["to"] for m in push.sent} == {TOKEN_A, TOKEN_B}


def test_offline_detection_alerts_once_per_outage(app, client, clock, push):
    elder, _, _ = setup_family(client)
    key = secrets.token_urlsafe(16)
    with app.app_context():
        db.session.add(Device(elder_user_id=elder["id"], serial="SN-2", api_key_hash=sha256_hex(key)))
        db.session.commit()
    headers = {"Authorization": f"Device {key}"}
    assert client.post("/api/v1/device/heartbeat", json={}, headers=headers).status_code == 200

    with app.app_context():
        clock.advance(seconds=app.config["DEVICE_OFFLINE_AFTER_SECONDS"] - 1)
        assert detect_offline_devices() == []
        clock.advance(seconds=2)
        alerts = detect_offline_devices()
        assert [a.type for a in alerts] == ["DEVICE_OFFLINE"]
        assert detect_offline_devices() == []
        assert db.session.query(Device).one().status == "offline"
    assert {m["data"]["type"] for m in push.sent} == {"DEVICE_OFFLINE"}
    assert len(push.sent) == 3

    client.post("/api/v1/device/heartbeat", json={}, headers=headers)
    overview = client.get("/api/v1/overview", headers=elder["headers"]).get_json()["data"]
    assert overview["device"]["status"] == "online"


def test_sos_location_is_stored_but_never_leaked_in_notifications(app, client, push):
    elder, _, _ = setup_family(client)
    response = client.post(
        "/api/v1/elders/me/sos",
        json={
            "location": {
                "latitude": 30.044419,
                "longitude": 31.235712,
                "accuracy_m": 8,
                "captured_at": "2026-11-22T08:59:30Z",
                "source": "gps",
            }
        },
        headers=elder["headers"],
    )
    assert response.status_code == 201
    stored = response.get_json()["data"]["alert"]["location"]
    assert stored["latitude"] == 30.044419
    assert stored["longitude"] == 31.235712
    assert stored["is_approximate"] is False

    assert push.sent
    for message in push.sent:
        text = message["title"] + message["body"]
        assert "30.044419" not in text and "31.235712" not in text
        assert set(message["data"]) == {"alertId", "elderId", "type"}


def test_fall_event_fans_out_to_every_linked_caregiver(app, client, push):
    """A device FALL event notifies every active linked caregiver installation."""
    elder, _, _ = setup_family(client)
    outsider = register(client, "caregiver")
    register_token(client, outsider, "ExponentPushToken[outsider000000000000]")

    key = secrets.token_urlsafe(16)
    with app.app_context():
        db.session.add(
            Device(elder_user_id=elder["id"], serial="EVV-DEMO-01", api_key_hash=sha256_hex(key))
        )
        db.session.commit()
    headers = {"Authorization": f"Device {key}"}

    client.post(
        "/api/v1/device/events",
        json={
            "type": "FALL",
            "occurred_at": "2026-11-21T08:59:30Z",
            "event_id": "fall-multi-1",
        },
        headers=headers,
    )

    expected_tokens = {TOKEN_A, TOKEN_B, TOKEN_C}
    assert {m["to"] for m in push.sent} == expected_tokens
    for message in push.sent:
        assert message["type"] == "FALL"
        assert message["data"]["type"] == "FALL"
        assert message["data"]["elderId"] == elder["id"]
        assert message["channelId"] == "evivor-emergency-v2"
        assert message["priority"] == "high"
        assert message["title"] == "DANGER — Possible Fall Detected"


def test_fall_event_location_attached_and_sent(app, client, push, clock):
    """A fresh elder location is attached to a FALL alert and sent to caregivers."""
    elder, sara, _ = setup_family(client)
    key = secrets.token_urlsafe(16)
    with app.app_context():
        db.session.add(
            Device(elder_user_id=elder["id"], serial="EVV-DEMO-02", api_key_hash=sha256_hex(key))
        )
        db.session.commit()
    headers = {"Authorization": f"Device {key}"}

    # Elder registers a fresh GPS location.
    client.post(
        "/api/v1/elders/me/location",
        json={
            "location": {
                "latitude": 30.044419,
                "longitude": 31.235712,
                "accuracy_m": 12.5,
                "captured_at": "2026-11-21T08:59:00+00:00",
                "source": "gps",
            }
        },
        headers=elder["headers"],
    )

    response = client.post(
        "/api/v1/device/events",
        json={
            "type": "FALL",
            "occurred_at": "2026-11-21T08:59:30Z",
            "event_id": "fall-loc-1",
        },
        headers=headers,
    )
    assert response.status_code == 201, response.get_json()
    alert = response.get_json()["data"]["alert"]
    assert alert["location"]["latitude"] == 30.044419
    assert alert["location"]["longitude"] == 31.235712
    assert alert["location"]["accuracy_m"] == 12.5
    assert alert["location"]["source"] == "gps"
    assert alert["location_status"] == "fresh"
    assert alert["location_age_seconds"] == 60

    fall_messages = [message for message in push.sent if message["type"] == "FALL"]
    assert {message["to"] for message in fall_messages} == {TOKEN_A, TOKEN_B, TOKEN_C}
    for message in fall_messages:
        assert message["data"]["location"] == alert["location"]

    clock.advance(minutes=20)
    history = client.get(
        f"/api/v1/alerts?elder_id={elder['id']}",
        headers=sara["headers"],
    ).get_json()["data"]["alerts"]
    assert history[0]["location_status"] == "fresh"
    assert history[0]["location_age_seconds"] == 60
    assert history[0]["location"] == alert["location"]


def test_fall_uses_only_the_device_associated_elders_location(client, push):
    elder, _, _ = setup_family(client)
    unrelated_elder = register(client, "elder")
    outsider = register(client, "caregiver")
    outsider_token = "ExponentPushToken[unlinked-caregiver000]"
    register_token(client, outsider, outsider_token)
    key = secrets.token_urlsafe(16)
    with client.application.app_context():
        db.session.add(
            Device(elder_user_id=elder["id"], serial="EVV-DEMO-OWNER", api_key_hash=sha256_hex(key))
        )
        db.session.commit()

    for account, latitude, longitude in (
        (elder, 30.044419, 31.235712),
        (unrelated_elder, 40.7128, -74.006),
    ):
        client.post(
            "/api/v1/elders/me/location",
            json={
                "location": {
                    "latitude": latitude,
                    "longitude": longitude,
                    "accuracy_m": 10,
                    "captured_at": "2026-11-21T08:59:30Z",
                    "source": "gps",
                }
            },
            headers=account["headers"],
        )

    response = client.post(
        "/api/v1/device/events",
        json={"type": "FALL", "occurred_at": "2026-11-21T08:59:30Z", "event_id": "fall-owner-1"},
        headers={"Authorization": f"Device {key}"},
    )
    assert response.status_code == 201
    alert = response.get_json()["data"]["alert"]
    assert alert["elder_id"] == elder["id"]
    assert alert["location"]["latitude"] == 30.044419
    assert alert["location"]["longitude"] == 31.235712
    assert outsider_token not in {message["to"] for message in push.sent}


def test_stale_fall_location_is_labeled_and_age_is_preserved(client, push):
    elder, _, _ = setup_family(client)
    key = secrets.token_urlsafe(16)
    with client.application.app_context():
        db.session.add(
            Device(elder_user_id=elder["id"], serial="EVV-DEMO-STALE", api_key_hash=sha256_hex(key))
        )
        db.session.commit()
    headers = {"Authorization": f"Device {key}"}
    client.post(
        "/api/v1/elders/me/location",
        json={
            "location": {
                "latitude": 30.044419,
                "longitude": 31.235712,
                "accuracy_m": 12.5,
                "captured_at": "2026-11-21T08:40:00Z",
                "source": "gps",
            }
        },
        headers=elder["headers"],
    )

    response = client.post(
        "/api/v1/device/events",
        json={"type": "FALL", "occurred_at": "2026-11-21T08:59:30Z", "event_id": "fall-stale-1"},
        headers=headers,
    )
    assert response.status_code == 201
    alert = response.get_json()["data"]["alert"]
    assert alert["location"]["source"] == "last_known"
    assert alert["location_status"] == "stale"
    assert alert["location_age_seconds"] == 1200
    for message in push.sent:
        assert message["data"]["location"] == alert["location"]
        assert "last known location" in message["body"].lower()


def test_fall_event_without_location_still_delivers(app, client, push):
    """Missing location never blocks fall alert delivery."""
    elder, _, _ = setup_family(client)
    key = secrets.token_urlsafe(16)
    with app.app_context():
        db.session.add(
            Device(elder_user_id=elder["id"], serial="EVV-DEMO-03", api_key_hash=sha256_hex(key))
        )
        db.session.commit()
    headers = {"Authorization": f"Device {key}"}

    # No location registered for this elder.
    response = client.post(
        "/api/v1/device/events",
        json={"type": "FALL", "occurred_at": "2026-11-21T09:00:00Z", "event_id": "fall-noloc-1"},
        headers=headers,
    )
    assert response.status_code == 201, response.get_json()
    alert = response.get_json()["data"]["alert"]
    assert alert["location"] is None
    assert alert["location_status"] == "unavailable"

    # Push still goes out to all linked caregivers.
    assert {m["to"] for m in push.sent} == {TOKEN_A, TOKEN_B, TOKEN_C}
    for message in push.sent:
        assert message["type"] == "FALL"
        assert message["data"]["location"]["location_status"] == "unavailable"
        assert message["data"]["location"]["latitude"] is None


def test_fall_location_above_accuracy_limit_is_not_attached(client, push):
    elder, _, _ = setup_family(client)
    key = secrets.token_urlsafe(16)
    with client.application.app_context():
        db.session.add(
            Device(elder_user_id=elder["id"], serial="EVV-DEMO-LOW-ACCURACY", api_key_hash=sha256_hex(key))
        )
        db.session.commit()
    headers = {"Authorization": f"Device {key}"}
    client.post(
        "/api/v1/elders/me/location",
        json={
            "location": {
                "latitude": 30.044419,
                "longitude": 31.235712,
                "accuracy_m": 900,
                "captured_at": "2026-11-21T08:59:00Z",
                "source": "gps",
            }
        },
        headers=elder["headers"],
    )

    response = client.post(
        "/api/v1/device/events",
        json={"type": "FALL", "occurred_at": "2026-11-21T08:59:30Z", "event_id": "fall-low-accuracy"},
        headers=headers,
    )
    assert response.status_code == 201
    alert = response.get_json()["data"]["alert"]
    assert alert["location"] is None
    assert alert["location_status"] == "unavailable"
    assert {message["to"] for message in push.sent} == {TOKEN_A, TOKEN_B, TOKEN_C}


def test_device_event_retries_failed_push_without_duplicate_alert(app, client, push):
    elder, _, _ = setup_family(client)
    key = secrets.token_urlsafe(16)
    with app.app_context():
        db.session.add(
            Device(elder_user_id=elder["id"], serial="EVV-DEMO-RETRY", api_key_hash=sha256_hex(key))
        )
        db.session.commit()
    headers = {"Authorization": f"Device {key}"}
    event = {
        "type": "FALL",
        "occurred_at": "2026-11-21T08:59:30Z",
        "event_id": "fall-push-retry-1",
    }

    push.raise_error = RuntimeError("push provider unavailable")
    failed = client.post("/api/v1/device/events", json=event, headers=headers)
    assert failed.status_code == 503
    alert_id = failed.get_json()["data"]["alert"]["id"]
    with app.app_context():
        assert Alert.query.count() == 1
        assert Alert.query.one().push_retry_pending is True

    push.raise_error = None
    retried = client.post("/api/v1/device/events", json=event, headers=headers)
    assert retried.status_code == 200
    assert retried.get_json()["data"]["duplicate"] is True
    assert retried.get_json()["data"]["alert"]["id"] == alert_id
    assert {message["to"] for message in push.sent} == {TOKEN_A, TOKEN_B, TOKEN_C}
    with app.app_context():
        assert Alert.query.count() == 1
        assert Alert.query.one().push_retry_pending is False


def test_device_event_retries_only_tokens_that_failed(client, push):
    elder, _, _ = setup_family(client)
    key = secrets.token_urlsafe(16)
    with client.application.app_context():
        db.session.add(
            Device(elder_user_id=elder["id"], serial="EVV-DEMO-PARTIAL-RETRY", api_key_hash=sha256_hex(key))
        )
        db.session.commit()
    headers = {"Authorization": f"Device {key}"}
    event = {
        "type": "FALL",
        "occurred_at": "2026-11-21T08:59:30Z",
        "event_id": "fall-partial-retry-1",
    }

    push.errors = {TOKEN_C: "MessageRateExceeded"}
    first = client.post("/api/v1/device/events", json=event, headers=headers)
    assert first.status_code == 503
    assert {message["to"] for message in push.sent} == {TOKEN_A, TOKEN_B, TOKEN_C}

    push.sent.clear()
    push.errors.clear()
    retry = client.post("/api/v1/device/events", json=event, headers=headers)
    assert retry.status_code == 200
    assert retry.get_json()["data"]["duplicate"] is True
    assert [message["to"] for message in push.sent] == [TOKEN_C]
    with client.application.app_context():
        assert Alert.query.count() == 1


def test_duplicate_fall_event_id_no_duplicate_notification(app, client, push):
    """Repeated (device, client_event_id) returns the original alert without a second push."""
    elder, _, _ = setup_family(client)
    key = secrets.token_urlsafe(16)
    with app.app_context():
        from evivor_api.models import Device
        from evivor_api.security import sha256_hex

        db.session.add(
            Device(elder_user_id=elder["id"], serial="EVV-DEMO-04", api_key_hash=sha256_hex(key))
        )
        db.session.commit()
    headers = {"Authorization": f"Device {key}"}

    first = client.post(
        "/api/v1/device/events",
        json={"type": "FALL", "occurred_at": "2026-11-21T09:01:00Z", "event_id": "fall-dup-1"},
        headers=headers,
    )
    assert first.status_code == 201
    alert_id = first.get_json()["data"]["alert"]["id"]
    push_count_after_first = len(push.sent)

    retry = client.post(
        "/api/v1/device/events",
        json={"type": "FALL", "occurred_at": "2026-11-21T09:01:00Z", "event_id": "fall-dup-1"},
        headers=headers,
    )
    assert retry.status_code == 200
    assert retry.get_json()["data"]["duplicate"] is True
    assert retry.get_json()["data"]["alert"]["id"] == alert_id
    assert len(push.sent) == push_count_after_first


def test_unlinked_caregiver_not_notified_on_fall(app, client, push):
    """A caregiver not linked to the elder receives no fall notification."""
    elder, _, _ = setup_family(client)
    outsider = register(client, "caregiver")
    register_token(client, outsider, "ExponentPushToken[outsider000000000000]")

    key = secrets.token_urlsafe(16)
    with app.app_context():
        from evivor_api.models import Device
        from evivor_api.security import sha256_hex

        db.session.add(
            Device(elder_user_id=elder["id"], serial="EVV-DEMO-05", api_key_hash=sha256_hex(key))
        )
        db.session.commit()
    headers = {"Authorization": f"Device {key}"}

    client.post(
        "/api/v1/device/events",
        json={"type": "FALL", "occurred_at": "2026-11-21T09:02:00Z", "event_id": "fall-outsider-1"},
        headers=headers,
    )
    outsider_token = "ExponentPushToken[outsider000000000000]"
    assert outsider_token not in {m["to"] for m in push.sent}


def test_elder_location_endpoints(app, client):
    """Elder can register and retrieve their own location; unlinked caregiver cannot."""
    elder = register(client, "elder", name="فاطمة محمود")
    caregiver = register(client, "caregiver")
    link(client, elder, caregiver)

    # No location yet.
    response = client.get("/api/v1/elders/me/location", headers=elder["headers"])
    assert response.status_code == 200
    assert response.get_json()["data"]["location"] is None

    # Register a location.
    response = client.post(
        "/api/v1/elders/me/location",
        json={
            "location": {
                "latitude": 30.044419,
                "longitude": 31.235712,
                "accuracy_m": 12.5,
                "captured_at": "2026-11-21T09:00:00+00:00",
                "source": "gps",
            }
        },
        headers=elder["headers"],
    )
    assert response.status_code == 200
    data = response.get_json()["data"]
    assert data["location"]["latitude"] == 30.044419
    assert data["location"]["longitude"] == 31.235712
    assert data["fresh"] is True

    # Retrieve it back.
    response = client.get("/api/v1/elders/me/location", headers=elder["headers"])
    assert response.status_code == 200
    assert response.get_json()["data"]["location"]["latitude"] == 30.044419

    # Unlinked caregiver cannot read the elder's location (404 via access control).
    response = client.get("/api/v1/elders/me/location", headers=caregiver["headers"])
    assert response.status_code == 403


def test_invalid_location_rejected(app, client):
    elder = register(client, "elder", name="فاطمة محمود")
    response = client.post(
        "/api/v1/elders/me/location",
        json={"location": {"latitude": 91, "longitude": 31.235712}},
        headers=elder["headers"],
    )
    assert response.status_code == 422
