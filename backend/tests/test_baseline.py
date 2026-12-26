import secrets

import pytest
from sqlalchemy.exc import IntegrityError

from conftest import link, register

from evivor_api.baseline import finalize
from evivor_api.errors import ApiError
from evivor_api.extensions import db
from evivor_api.models import Alert, BaselineBatch, BaselineProfile, BaselineSession, Device
from evivor_api.security import sha256_hex


@pytest.fixture
def baseline_env(app, client):
    elder = register(client, "elder")
    caregiver = register(client, "caregiver")
    link(client, elder, caregiver)
    key = secrets.token_urlsafe(24)
    with app.app_context():
        db.session.add(Device(elder_user_id=elder["id"], serial="EVV-9001", api_key_hash=sha256_hex(key)))
        db.session.commit()
    return {"elder": elder, "caregiver": caregiver, "device": {"Authorization": f"Device {key}"}}


def start(client, elder, activity="walking", consent="2026-01", target=None):
    body = {"activity": activity, "consent_version": consent}
    if target is not None:
        body["target_samples"] = target
    return client.post("/api/v1/baseline/sessions", json=body, headers=elder["headers"])


def make_sample(**overrides):
    base = {"ax": 0.1, "ay": -0.9, "az": 0.2, "gx": 3.0, "gy": 1.0, "gz": -2.0}
    base.update(overrides)
    return base


def upload(client, device_headers, session_id, activity="walking", samples=None, batch_id="batch-1"):
    return client.post(
        "/api/v1/device/baseline/samples",
        json={
            "session_id": session_id,
            "activity": activity,
            "batch_id": batch_id,
            "samples": samples or [make_sample()],
        },
        headers=device_headers,
    )


def complete(client, elder, session_id):
    return client.post(f"/api/v1/baseline/sessions/{session_id}/complete", headers=elder["headers"])


def test_baseline_requires_auth_and_consent(client, baseline_env):
    elder = baseline_env["elder"]
    assert client.get("/api/v1/baseline").status_code == 401
    assert client.post("/api/v1/baseline/sessions", json={}).status_code == 401

    no_consent = client.post("/api/v1/baseline/sessions", json={"activity": "walking"}, headers=elder["headers"])
    assert no_consent.status_code == 422
    assert no_consent.get_json()["error"]["details"]["fields"]["consent_version"] == "required"

    bad_activity = client.post(
        "/api/v1/baseline/sessions",
        json={"activity": "jogging", "consent_version": "2026-01"},
        headers=elder["headers"],
    )
    assert bad_activity.status_code == 422
    assert bad_activity.get_json()["error"]["details"]["fields"]["activity"] == "invalid_activity"

    created = start(client, elder)
    assert created.status_code == 201
    body = created.get_json()["data"]
    assert body["session"]["status"] == "active"
    assert body["session"]["consent_version"] == "2026-01"
    assert "walking" in body["allowed_activities"]


def test_only_one_active_session_per_elder(app, client, baseline_env):
    elder = baseline_env["elder"]
    first_id = start(client, elder).get_json()["data"]["session"]["id"]
    second_id = start(client, elder, activity="sitting").get_json()["data"]["session"]["id"]

    with app.app_context():
        assert db.session.get(BaselineSession, first_id).status == "cancelled"
        assert db.session.get(BaselineSession, second_id).status == "active"


def test_session_start_authorization(client, baseline_env):
    elder = baseline_env["elder"]
    caregiver = baseline_env["caregiver"]

    # A caregiver must name an elder they are linked to.
    assert (
        client.post(
            "/api/v1/baseline/sessions",
            json={"activity": "walking", "consent_version": "2026-01"},
            headers=caregiver["headers"],
        ).status_code
        == 400
    )
    assert start(client, caregiver, activity="walking").status_code == 400  # no elder_id in query

    ok = client.post(
        "/api/v1/baseline/sessions",
        json={"activity": "walking", "consent_version": "2026-01"},
        headers=caregiver["headers"],
        query_string={"elder_id": elder["id"]},
    )
    assert ok.status_code == 201

    stranger = register(client, "caregiver")
    denied = client.post(
        "/api/v1/baseline/sessions",
        json={"activity": "walking", "consent_version": "2026-01"},
        headers=stranger["headers"],
        query_string={"elder_id": elder["id"]},
    )
    assert denied.status_code == 404


def test_device_upload_requires_active_session(app, client, baseline_env):
    elder = baseline_env["elder"]
    device = baseline_env["device"]

    assert client.post("/api/v1/device/baseline/samples", json={}).status_code == 401

    session_id = start(client, elder).get_json()["data"]["session"]["id"]
    assert upload(client, device, "does-not-exist").status_code == 404

    mismatch = upload(client, device, session_id, activity="sitting")
    assert mismatch.status_code == 422
    assert mismatch.get_json()["error"]["details"]["fields"]["activity"] == "activity_mismatch"

    bad = upload(client, device, session_id, samples=[make_sample(ax=99.0)])
    assert bad.status_code == 422
    assert bad.get_json()["error"]["details"]["fields"]["samples[0].ax"] == "out_of_range"

    accepted = upload(client, device, session_id, samples=[make_sample(), make_sample(), make_sample()])
    assert accepted.status_code == 200
    body = accepted.get_json()["data"]
    assert body["accepted_samples"] == 3
    assert body["received_samples"] == 3

    with app.app_context():
        session = db.session.get(BaselineSession, session_id)
        # Only aggregate statistics are stored: no raw sample array is persisted.
        assert set(session.stats_json.keys()) == {"samples", "channels"}
        assert session.stats_json["samples"] == 3
        assert session.stats_json["channels"]["ax"]["count"] == 3


def test_device_cannot_upload_for_another_elder(app, client, baseline_env):
    elder = baseline_env["elder"]
    session_id = start(client, elder).get_json()["data"]["session"]["id"]

    other_elder = register(client, "elder")
    other_key = secrets.token_urlsafe(24)
    with app.app_context():
        db.session.add(Device(elder_user_id=other_elder["id"], serial="EVV-9002", api_key_hash=sha256_hex(other_key)))
        db.session.commit()
    other_device = {"Authorization": f"Device {other_key}"}

    assert upload(client, other_device, session_id).status_code == 404


def test_complete_creates_profile_and_recalibration_supersedes(app, client, baseline_env):
    elder = baseline_env["elder"]
    caregiver = baseline_env["caregiver"]
    device = baseline_env["device"]
    app.config["BASELINE_MIN_SAMPLES"] = 1

    first = start(client, elder, activity="walking").get_json()["data"]["session"]["id"]
    upload(client, device, first, samples=[make_sample(), make_sample()])
    completed = complete(client, elder, first)
    assert completed.status_code == 200
    profile = completed.get_json()["data"]["profile"]
    assert profile["version"] == 1
    assert profile["activity"] == "walking"
    assert profile["status"] == "active"
    assert profile["samples_used"] == 2
    assert profile["summary"]["channels"]["ax"]["count"] == 2

    status = client.get(f"/api/v1/baseline?elder_id={elder['id']}", headers=caregiver["headers"]).get_json()["data"]
    assert status["status"] == "ready"
    assert status["activities_covered"] == ["walking"]
    assert status["current_session"] is None

    # Recalibrating the same activity supersedes the previous profile only.
    second = start(client, elder, activity="walking").get_json()["data"]["session"]["id"]
    upload(client, device, second, samples=[make_sample(), make_sample(), make_sample()])
    complete(client, elder, second)

    sitting = start(client, elder, activity="sitting").get_json()["data"]["session"]["id"]
    upload(client, device, sitting, activity="sitting", samples=[make_sample()])
    complete(client, elder, sitting)

    with app.app_context():
        active = BaselineProfile.query.filter_by(elder_user_id=elder["id"], status="active").all()
        assert {(p.activity, p.version) for p in active} == {("walking", 2), ("sitting", 3)}
        superseded = BaselineProfile.query.filter_by(
            elder_user_id=elder["id"], activity="walking", status="superseded"
        ).one()
        assert superseded.version == 1
        assert superseded.superseded_by is not None


def test_baseline_never_touches_alerts(app, client, baseline_env):
    elder = baseline_env["elder"]
    device = baseline_env["device"]
    app.config["BASELINE_MIN_SAMPLES"] = 1

    session_id = start(client, elder).get_json()["data"]["session"]["id"]
    upload(client, device, session_id, samples=[make_sample()])
    complete(client, elder, session_id)

    with app.app_context():
        assert Alert.query.count() == 0


def test_expired_session_is_rejected(app, client, baseline_env, clock):
    elder = baseline_env["elder"]
    device = baseline_env["device"]

    session_id = start(client, elder).get_json()["data"]["session"]["id"]
    clock.advance(minutes=16)

    rejected = upload(client, device, session_id)
    assert rejected.status_code == 409
    assert rejected.get_json()["error"]["code"] == "baseline_session_expired"

    status = client.get("/api/v1/baseline", headers=elder["headers"]).get_json()["data"]
    assert status["status"] == "none"
    assert status["current_session"] is None


def test_baseline_status_is_private(client, baseline_env):
    elder = baseline_env["elder"]
    stranger = register(client, "caregiver")
    denied = client.get(f"/api/v1/baseline?elder_id={elder['id']}", headers=stranger["headers"])
    assert denied.status_code == 404

    own = client.get("/api/v1/baseline", headers=elder["headers"])
    assert own.status_code == 200
    assert own.get_json()["data"]["status"] == "none"


def test_target_samples_below_minimum_is_rejected(app, client, baseline_env):
    elder = baseline_env["elder"]
    app.config["BASELINE_MIN_SAMPLES"] = 10

    below = start(client, elder, target=5)
    assert below.status_code == 422
    assert below.get_json()["error"]["details"]["fields"]["target_samples"] == "below_minimum"

    assert start(client, elder, target=10).status_code == 201

    above_cap = start(client, elder, target=5001)
    assert above_cap.status_code == 422
    assert above_cap.get_json()["error"]["details"]["fields"]["target_samples"] == "invalid"


def test_completion_requires_sufficient_samples(app, client, baseline_env):
    elder = baseline_env["elder"]
    device = baseline_env["device"]
    app.config["BASELINE_MIN_SAMPLES"] = 3

    session_id = start(client, elder, target=3).get_json()["data"]["session"]["id"]

    # No samples at all.
    zero = complete(client, elder, session_id)
    assert zero.status_code == 409
    assert zero.get_json()["error"]["code"] == "baseline_samples_insufficient"
    with app.app_context():
        assert BaselineProfile.query.count() == 0

    # Fewer samples than the target.
    upload(client, device, session_id, samples=[make_sample(), make_sample()], batch_id="few-1")
    few = complete(client, elder, session_id)
    assert few.status_code == 409
    assert few.get_json()["error"]["code"] == "baseline_samples_insufficient"
    with app.app_context():
        assert BaselineProfile.query.count() == 0

    # Exactly the target number of samples succeeds.
    upload(client, device, session_id, samples=[make_sample()], batch_id="exact-1")
    success = complete(client, elder, session_id)
    assert success.status_code == 200
    profile = success.get_json()["data"]["profile"]
    assert profile["samples_used"] == 3
    assert profile["summary"]["samples"] == 3


def test_completion_rejects_expired_session(app, client, baseline_env, clock):
    elder = baseline_env["elder"]
    device = baseline_env["device"]
    app.config["BASELINE_MIN_SAMPLES"] = 1

    session_id = start(client, elder, target=1).get_json()["data"]["session"]["id"]
    upload(client, device, session_id, samples=[make_sample()], batch_id="exp-1")
    clock.advance(minutes=16)

    expired = complete(client, elder, session_id)
    assert expired.status_code == 409
    assert expired.get_json()["error"]["code"] == "baseline_session_expired"
    with app.app_context():
        assert BaselineProfile.query.count() == 0


def test_finalize_enforces_minimum_for_direct_callers(app, client, baseline_env):
    elder = baseline_env["elder"]
    app.config["BASELINE_MIN_SAMPLES"] = 3
    session_id = start(client, elder, target=3).get_json()["data"]["session"]["id"]

    with app.app_context():
        session = db.session.get(BaselineSession, session_id)
        with pytest.raises(ApiError) as excinfo:
            finalize(session)
        assert excinfo.value.status == 409
        assert excinfo.value.code == "baseline_samples_insufficient"
        assert BaselineProfile.query.count() == 0


def test_batch_id_is_required(client, baseline_env):
    elder = baseline_env["elder"]
    device = baseline_env["device"]
    session_id = start(client, elder).get_json()["data"]["session"]["id"]

    response = client.post(
        "/api/v1/device/baseline/samples",
        json={"session_id": session_id, "activity": "walking", "samples": [make_sample()]},
        headers=device,
    )
    assert response.status_code == 422
    assert response.get_json()["error"]["details"]["fields"]["batch_id"] == "required"


def test_device_batch_upload_is_idempotent(app, client, baseline_env):
    elder = baseline_env["elder"]
    device = baseline_env["device"]
    session_id = start(client, elder).get_json()["data"]["session"]["id"]
    samples = [make_sample(), make_sample(), make_sample()]

    first = upload(client, device, session_id, samples=samples, batch_id="beta-1")
    assert first.status_code == 200
    assert first.get_json()["data"]["accepted_samples"] == 3
    assert first.get_json()["data"]["duplicate"] is False

    retry = upload(client, device, session_id, samples=samples, batch_id="beta-1")
    assert retry.status_code == 200
    body = retry.get_json()["data"]
    assert body["duplicate"] is True
    assert body["accepted_samples"] == 3
    assert body["received_samples"] == 3

    with app.app_context():
        assert db.session.get(BaselineSession, session_id).received_samples == 3
        assert BaselineBatch.query.count() == 1


def test_batch_id_reuse_with_different_content_conflicts(app, client, baseline_env):
    elder = baseline_env["elder"]
    device = baseline_env["device"]
    session_id = start(client, elder).get_json()["data"]["session"]["id"]

    assert upload(client, device, session_id, samples=[make_sample()], batch_id="beta-2").status_code == 200
    conflict = upload(client, device, session_id, samples=[make_sample(ax=0.5)], batch_id="beta-2")
    assert conflict.status_code == 409
    assert conflict.get_json()["error"]["code"] == "baseline_batch_conflict"

    with app.app_context():
        assert db.session.get(BaselineSession, session_id).received_samples == 1
        assert BaselineBatch.query.count() == 1


def test_distinct_batches_accumulate(app, client, baseline_env):
    elder = baseline_env["elder"]
    device = baseline_env["device"]
    session_id = start(client, elder).get_json()["data"]["session"]["id"]

    upload(client, device, session_id, samples=[make_sample(), make_sample()], batch_id="a")
    upload(client, device, session_id, samples=[make_sample()], batch_id="b")

    with app.app_context():
        assert db.session.get(BaselineSession, session_id).received_samples == 3
        assert BaselineBatch.query.count() == 2


def test_failed_batch_leaves_no_partial_aggregate(app, client, baseline_env):
    elder = baseline_env["elder"]
    device = baseline_env["device"]
    session_id = start(client, elder).get_json()["data"]["session"]["id"]

    bad = upload(client, device, session_id, samples=[make_sample(), make_sample(ax=99.0)], batch_id="bad-1")
    assert bad.status_code == 422

    with app.app_context():
        session = db.session.get(BaselineSession, session_id)
        assert session.received_samples == 0
        assert (session.stats_json or {}).get("samples", 0) == 0
        assert BaselineBatch.query.count() == 0


def test_database_guarantees_one_active_profile_per_activity(app, client, baseline_env):
    elder = baseline_env["elder"]
    device = baseline_env["device"]
    app.config["BASELINE_MIN_SAMPLES"] = 1

    session_id = start(client, elder).get_json()["data"]["session"]["id"]
    upload(client, device, session_id, samples=[make_sample()], batch_id="p4-1")
    assert complete(client, elder, session_id).status_code == 200

    with app.app_context():
        # A second active profile for the same (elder, activity) violates the partial
        # unique index; recalibration must go through finalize() which supersedes first.
        db.session.add(
            BaselineProfile(
                elder_user_id=elder["id"],
                version=99,
                status="active",
                activity="walking",
                algorithm_version="v1",
            )
        )
        with pytest.raises(IntegrityError):
            db.session.commit()
        db.session.rollback()
        active = BaselineProfile.query.filter_by(
            elder_user_id=elder["id"], activity="walking", status="active"
        ).count()
        assert active == 1


def test_device_discovers_active_session(app, client, baseline_env):
    elder = baseline_env["elder"]
    device = baseline_env["device"]
    app.config["BASELINE_MIN_SAMPLES"] = 1

    session_id = start(client, elder, target=5).get_json()["data"]["session"]["id"]
    upload(client, device, session_id, samples=[make_sample(), make_sample()], batch_id="disc-1")

    response = client.get("/api/v1/device/baseline/session", headers=device)
    assert response.status_code == 200
    body = response.get_json()["data"]
    assert body["active"] is True
    assert body["session"]["session_id"] == session_id
    assert body["session"]["activity"] == "walking"
    assert body["session"]["target_samples"] == 5
    assert body["session"]["received_samples"] == 2
    assert body["session"]["expires_at"] is not None
    assert body["server_time"] is not None


def test_device_reports_no_active_session(client, baseline_env):
    response = client.get("/api/v1/device/baseline/session", headers=baseline_env["device"])
    assert response.status_code == 200
    body = response.get_json()["data"]
    assert body["active"] is False
    assert body["session"] is None
    assert body["server_time"] is not None


def test_device_session_discovery_requires_auth(client):
    assert client.get("/api/v1/device/baseline/session").status_code == 401
    assert (
        client.get("/api/v1/device/baseline/session", headers={"Authorization": "Device wrong"}).status_code == 401
    )


def test_device_cannot_see_another_elders_session(app, client, baseline_env):
    elder = baseline_env["elder"]
    device = baseline_env["device"]
    app.config["BASELINE_MIN_SAMPLES"] = 1

    own_id = start(client, elder).get_json()["data"]["session"]["id"]

    other_elder = register(client, "elder")
    other_key = secrets.token_urlsafe(24)
    with app.app_context():
        db.session.add(
            Device(elder_user_id=other_elder["id"], serial="EVV-9003", api_key_hash=sha256_hex(other_key))
        )
        db.session.commit()
    other_id = start(client, other_elder, activity="sitting").get_json()["data"]["session"]["id"]
    assert other_id != own_id

    body = client.get("/api/v1/device/baseline/session", headers=device).get_json()["data"]
    assert body["active"] is True
    assert body["session"]["session_id"] == own_id


def test_session_for_another_device_is_not_exposed(app, client, baseline_env):
    elder = baseline_env["elder"]
    device = baseline_env["device"]
    used_id = start(client, elder).get_json()["data"]["session"]["id"]

    # Binding the session to a different device must hide it from this device.
    other_elder = register(client, "elder")
    other_key = secrets.token_urlsafe(24)
    with app.app_context():
        other = Device(elder_user_id=other_elder["id"], serial="EVV-9004", api_key_hash=sha256_hex(other_key))
        db.session.add(other)
        db.session.flush()
        db.session.get(BaselineSession, used_id).device_id = other.id
        db.session.commit()

    body = client.get("/api/v1/device/baseline/session", headers=device).get_json()["data"]
    assert body["active"] is False
    assert body["session"] is None


def test_expired_session_is_not_discovered(client, baseline_env, clock):
    elder = baseline_env["elder"]
    device = baseline_env["device"]
    start(client, elder)
    clock.advance(minutes=16)

    body = client.get("/api/v1/device/baseline/session", headers=device).get_json()["data"]
    assert body["active"] is False
    assert body["session"] is None
