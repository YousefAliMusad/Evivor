import secrets

import pytest

from conftest import link, register

from evivor_api.extensions import db
from evivor_api.models import Alert, Device, VitalReading
from evivor_api.security import sha256_hex
from evivor_api.timeutil import utcnow


def add_data(app, elder_id):
    with app.app_context():
        key = secrets.token_urlsafe(16)
        device = Device(elder_user_id=elder_id, serial=f"SN-{elder_id[:6]}", api_key_hash=sha256_hex(key))
        db.session.add(device)
        db.session.flush()
        db.session.add(VitalReading(elder_user_id=elder_id, device_id=device.id, recorded_at=utcnow(), heart_rate_bpm=78, spo2_percent=97, body_temperature_c=36.7))
        alert = Alert(elder_user_id=elder_id, device_id=device.id, type="FALL", source="device", occurred_at=utcnow())
        db.session.add(alert)
        db.session.commit()
        return alert.id


@pytest.fixture
def family(app, client):
    elder = register(client, "elder", name="فاطمة محمود", profile={"blood_type": "B+", "allergies": "البنسلين"})
    caregiver = register(client, "caregiver", name="سارة أحمد")
    outsider = register(client, "caregiver", name="غريب")
    link(client, elder, caregiver)
    alert_id = add_data(app, elder["id"])
    return elder, caregiver, outsider, alert_id


def test_linked_caregiver_sees_profile_vitals_alerts(client, family):
    elder, caregiver, _, alert_id = family
    q = f"?elder_id={elder['id']}"
    overview = client.get(f"/api/v1/overview{q}", headers=caregiver["headers"]).get_json()["data"]
    assert overview["elder"]["full_name"] == "فاطمة محمود"
    assert overview["elder"]["blood_type"] == "B+"
    assert overview["elder"]["allergies"] == "البنسلين"
    assert overview["latest_reading"]["heart_rate_bpm"] == 78
    assert overview["units"]["body_temperature_c"] == "degrees_celsius"
    assert overview["device"]["status"] == "unknown"
    assert overview["active_alert_count"] == 1
    assert [m["id"] for m in overview["care_team"]] == [caregiver["id"]]
    assert "password" not in str(overview).lower()

    alerts = client.get(f"/api/v1/alerts{q}", headers=caregiver["headers"]).get_json()["data"]["alerts"]
    assert [a["id"] for a in alerts] == [alert_id]
    readings = client.get(f"/api/v1/readings{q}&hours=12", headers=caregiver["headers"]).get_json()["data"]
    assert len(readings["readings"]) == 1


@pytest.mark.parametrize("path", ["/api/v1/overview", "/api/v1/alerts", "/api/v1/readings"])
def test_unrelated_caregiver_cannot_read_by_guessing_id(client, family, path):
    elder, _, outsider, _ = family
    response = client.get(f"{path}?elder_id={elder['id']}", headers=outsider["headers"])
    assert response.status_code == 404
    unknown = client.get(f"{path}?elder_id={'0' * 32}", headers=outsider["headers"])
    assert unknown.get_json() == response.get_json()


def test_caregiver_must_name_an_elder(client, family):
    _, caregiver, _, _ = family
    assert client.get("/api/v1/overview", headers=caregiver["headers"]).status_code == 400


def test_elder_reads_only_own_data(client, family):
    elder, caregiver, _, _ = family
    other_elder = register(client, "elder")
    own = client.get("/api/v1/overview", headers=elder["headers"])
    assert own.status_code == 200
    assert own.get_json()["data"]["elder"]["id"] == elder["id"]
    assert client.get(f"/api/v1/overview?elder_id={other_elder['id']}", headers=elder["headers"]).status_code == 404
    # A caregiver ID is never a valid elder target.
    assert client.get(f"/api/v1/overview?elder_id={caregiver['id']}", headers=caregiver["headers"]).status_code == 404


def test_unauthenticated_requests_rejected(client, family):
    elder, _, _, alert_id = family
    assert client.get(f"/api/v1/overview?elder_id={elder['id']}").status_code == 401
    assert client.post(f"/api/v1/alerts/{alert_id}/acknowledge").status_code == 401


def test_acknowledge_records_who_and_when_and_is_idempotent(app, client, clock, family):
    elder, caregiver, outsider, alert_id = family
    second = register(client, "caregiver", name="عمر")
    link(client, elder, second)

    assert client.post(f"/api/v1/alerts/{alert_id}/acknowledge", headers=outsider["headers"]).status_code == 404

    first_ack = client.post(f"/api/v1/alerts/{alert_id}/acknowledge", headers=caregiver["headers"])
    assert first_ack.status_code == 200
    body = first_ack.get_json()["data"]["alert"]
    assert body["status"] == "acknowledged"
    assert body["acknowledgement"] == {
        "acknowledged_at": "2026-11-21T09:00:00Z",
        "caregiver_id": caregiver["id"],
        "caregiver_name": "سارة أحمد",
    }

    clock.advance(minutes=5)
    again = client.post(f"/api/v1/alerts/{alert_id}/acknowledge", headers=second["headers"]).get_json()["data"]["alert"]
    assert again["acknowledgement"]["caregiver_id"] == caregiver["id"]
    assert again["acknowledgement"]["acknowledged_at"] == "2026-11-21T09:00:00Z"

    active = client.get(f"/api/v1/alerts?elder_id={elder['id']}&status=active", headers=caregiver["headers"])
    assert active.get_json()["data"]["alerts"] == []
    with app.app_context():
        assert db.session.get(Alert, alert_id).acknowledged_by_user_id == caregiver["id"]


def test_elder_cannot_acknowledge(client, family):
    elder, _, _, alert_id = family
    assert client.post(f"/api/v1/alerts/{alert_id}/acknowledge", headers=elder["headers"]).status_code == 403


def test_elder_removes_caregiver_and_access_is_revoked_immediately(client, family):
    elder, caregiver, _, alert_id = family
    q = f"?elder_id={elder['id']}"
    assert client.get(f"/api/v1/overview{q}", headers=caregiver["headers"]).status_code == 200

    removed = client.delete(f"/api/v1/elders/me/caregivers/{caregiver['id']}", headers=elder["headers"])
    assert removed.status_code == 200

    # Same access token, immediately after removal.
    assert client.get(f"/api/v1/overview{q}", headers=caregiver["headers"]).status_code == 404
    assert client.get(f"/api/v1/alerts{q}", headers=caregiver["headers"]).status_code == 404
    assert client.post(f"/api/v1/alerts/{alert_id}/acknowledge", headers=caregiver["headers"]).status_code == 404
    assert client.get("/api/v1/caregivers/me/elders", headers=caregiver["headers"]).get_json()["data"]["elders"] == []
    assert client.get("/api/v1/elders/me/caregivers", headers=elder["headers"]).get_json()["data"]["caregivers"] == []


def test_elder_cannot_remove_someone_not_on_team(client, family):
    elder, _, outsider, _ = family
    response = client.delete(f"/api/v1/elders/me/caregivers/{outsider['id']}", headers=elder["headers"])
    assert response.status_code == 404


def test_caregiver_cannot_use_elder_endpoints(client, family):
    _, caregiver, _, _ = family
    assert client.get("/api/v1/elders/me/caregivers", headers=caregiver["headers"]).status_code == 403
    assert client.post("/api/v1/elders/me/sos", headers=caregiver["headers"]).status_code == 403


def test_query_validation(client, family):
    elder, caregiver, _, _ = family
    q = f"?elder_id={elder['id']}"
    assert client.get(f"/api/v1/readings{q}&hours=999", headers=caregiver["headers"]).status_code == 422
    assert client.get(f"/api/v1/alerts{q}&status=weird", headers=caregiver["headers"]).status_code == 422
