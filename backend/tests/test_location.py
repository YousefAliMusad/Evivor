from conftest import link, register

from evivor_api.extensions import db
from evivor_api.models import Alert
from evivor_api.timeutil import utcnow


def sos_body(**location):
    return {"location": location}


VALID_LOCATION = {
    "latitude": 30.044419,
    "longitude": 31.235712,
    "accuracy_m": 12.5,
    "captured_at": "2026-11-21T09:00:00+00:00",
    "source": "gps",
}


def test_sos_location_is_stored_and_visible_to_linked_caregiver(app, client, push):
    elder = register(client, "elder", name="فاطمة محمود")
    caregiver = register(client, "caregiver")
    link(client, elder, caregiver)

    response = client.post("/api/v1/elders/me/sos", json=sos_body(**VALID_LOCATION), headers=elder["headers"])
    assert response.status_code == 201, response.get_json()
    location = response.get_json()["data"]["alert"]["location"]
    assert location["latitude"] == VALID_LOCATION["latitude"]
    assert location["longitude"] == VALID_LOCATION["longitude"]
    assert location["accuracy_m"] == VALID_LOCATION["accuracy_m"]
    assert location["source"] == "gps"
    assert location["is_approximate"] is False
    assert location["captured_at"].startswith("2026-11-21T09:00:00")

    with app.app_context():
        alert = db.session.query(Alert).one()
        assert alert.location_lat == VALID_LOCATION["latitude"]
        assert alert.location_source == "gps"

    listed = client.get(f"/api/v1/alerts?elder_id={elder['id']}", headers=caregiver["headers"])
    assert listed.status_code == 200
    assert listed.get_json()["data"]["alerts"][0]["location"]["latitude"] == VALID_LOCATION["latitude"]


def test_unlinked_caregiver_cannot_read_alert_location(client):
    elder = register(client, "elder")
    outsider = register(client, "caregiver")
    client.post("/api/v1/elders/me/sos", json=sos_body(**VALID_LOCATION), headers=elder["headers"])

    response = client.get(f"/api/v1/alerts?elder_id={elder['id']}", headers=outsider["headers"])
    assert response.status_code == 404


def test_sos_without_location_still_succeeds(client):
    elder = register(client, "elder")
    response = client.post("/api/v1/elders/me/sos", headers=elder["headers"])
    assert response.status_code == 201
    assert response.get_json()["data"]["alert"]["location"] is None


def test_last_known_location_is_marked_approximate(client):
    elder = register(client, "elder")
    response = client.post(
        "/api/v1/elders/me/sos",
        json=sos_body(**{**VALID_LOCATION, "source": "last_known", "captured_at": "2026-11-21T08:40:00+00:00"}),
        headers=elder["headers"],
    )
    assert response.status_code == 201
    location = response.get_json()["data"]["alert"]["location"]
    assert location["source"] == "last_known"
    assert location["is_approximate"] is True


def test_invalid_coordinates_are_rejected(client):
    elder = register(client, "elder")
    for field, value in (("latitude", 91), ("latitude", -91), ("longitude", 181), ("longitude", -181)):
        body = sos_body(**{**VALID_LOCATION, field: value})
        response = client.post("/api/v1/elders/me/sos", json=body, headers=elder["headers"])
        assert response.status_code == 422, (field, value)
        assert f"location.{field}" in response.get_json()["error"]["details"]["fields"]

    negative_accuracy = client.post(
        "/api/v1/elders/me/sos",
        json=sos_body(**{**VALID_LOCATION, "accuracy_m": -3}),
        headers=elder["headers"],
    )
    assert negative_accuracy.status_code == 422


def test_alert_created_without_location_has_no_fabricated_coordinates(app, client):
    elder = register(client, "elder")
    with app.app_context():
        db.session.add(Alert(elder_user_id=elder["id"], type="SOS", source="app", occurred_at=utcnow()))
        db.session.commit()
    listed = client.get("/api/v1/alerts", headers=elder["headers"])
    assert listed.status_code == 200
    assert listed.get_json()["data"]["alerts"][0]["location"] is None
