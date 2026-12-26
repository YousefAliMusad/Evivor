import threading

from sqlalchemy import text

from conftest import bearer, create_invitation, link, register

from evivor_api import create_app
from evivor_api.extensions import db
from evivor_api.models import CaregiverLink, Device, PairingInvitation
from evivor_api.security import sha256_hex


def redeem(client, caregiver, **body):
    return client.post("/api/v1/pairing/redeem", json=body, headers=caregiver["headers"])


def test_elder_device_claim_requires_matching_serial_and_key(app, client):
    elder = register(client, "elder")
    outsider = register(client, "elder")
    with app.app_context():
        db.session.add(
            Device(
                elder_user_id=elder["id"],
                serial="EVV-DEMO-01",
                api_key_hash=sha256_hex("real-device-key"),
            )
        )
        db.session.commit()

    wrong_key = client.post(
        "/api/v1/elders/me/device",
        json={"serial": "EVV-DEMO-01", "api_key": "wrong"},
        headers=outsider["headers"],
    )
    assert wrong_key.status_code == 401

    wrong_owner = client.post(
        "/api/v1/elders/me/device",
        json={"serial": "EVV-DEMO-01", "api_key": "real-device-key"},
        headers=outsider["headers"],
    )
    assert wrong_owner.status_code == 409

    own = client.post(
        "/api/v1/elders/me/device",
        json={"serial": "EVV-DEMO-01", "api_key": "real-device-key"},
        headers=elder["headers"],
    )
    assert own.status_code == 200


def test_unassigned_registered_device_can_be_claimed_without_rotating_key(app, client):
    elder = register(client, "elder")
    other_elder = register(client, "elder")
    key = "preserved-device-key"
    key_hash = sha256_hex(key)
    with app.app_context():
        db.session.add(
            Device(
                elder_user_id=None,
                serial="EVV-DEMO-01",
                api_key_hash=key_hash,
            )
        )
        db.session.commit()

    claimed = client.post(
        "/api/v1/elders/me/device",
        json={"serial": "EVV-DEMO-01", "api_key": key},
        headers=elder["headers"],
    )
    assert claimed.status_code == 200
    with app.app_context():
        device = Device.query.filter_by(serial="EVV-DEMO-01").one()
        assert device.elder_user_id == elder["id"]
        assert device.api_key_hash == key_hash

    conflict = client.post(
        "/api/v1/elders/me/device",
        json={"serial": "EVV-DEMO-01", "api_key": key},
        headers=other_elder["headers"],
    )
    assert conflict.status_code == 409


def test_invitation_payload_is_opaque_and_only_hashes_are_stored(app, client, clock):
    elder = register(client, "elder", profile={"blood_type": "O+"})
    data = create_invitation(client, elder)
    token, code = data["qr_payload"], data["manual_code"]

    assert len(code) == 8 and code.isalnum() and code.upper() == code
    assert data["lifetime_seconds"] == 600
    assert data["invitation"]["expires_at"] == "2026-11-21T09:10:00Z"
    assert elder["id"] not in token and "O+" not in token and elder["phone"] not in token
    assert len(token) >= 43

    with app.app_context():
        row = PairingInvitation.query.one()
        assert row.token_hash == sha256_hex(token)
        assert token not in (row.token_hash, row.code_hash) and code not in (row.token_hash, row.code_hash)


def test_redeem_with_qr_token_links_immediately(app, client):
    elder = register(client, "elder", name="فاطمة محمود")
    caregiver = register(client, "caregiver")
    data = create_invitation(client, elder)

    response = redeem(client, caregiver, token=data["qr_payload"])
    assert response.status_code == 200
    body = response.get_json()["data"]
    assert body["elder"] == {"id": elder["id"], "full_name": "فاطمة محمود"}

    elders = client.get("/api/v1/caregivers/me/elders", headers=caregiver["headers"]).get_json()["data"]["elders"]
    assert [e["id"] for e in elders] == [elder["id"]]
    team = client.get("/api/v1/elders/me/caregivers", headers=elder["headers"]).get_json()["data"]["caregivers"]
    assert [c["id"] for c in team] == [caregiver["id"]]

    current = client.get("/api/v1/pairing/invitations/current", headers=elder["headers"]).get_json()["data"]
    assert current["invitation"]["status"] == "consumed"
    assert current["invitation"]["consumed_by"]["id"] == caregiver["id"]


def test_redeem_with_manual_code_is_case_and_separator_insensitive(client):
    elder = register(client, "elder")
    caregiver = register(client, "caregiver")
    code = create_invitation(client, elder)["manual_code"]
    response = redeem(client, caregiver, code=f" {code[:4].lower()}-{code[4:]} ")
    assert response.status_code == 200


def test_invitation_is_single_use(client):
    elder = register(client, "elder")
    first, second = register(client, "caregiver"), register(client, "caregiver")
    data = create_invitation(client, elder)
    assert redeem(client, first, token=data["qr_payload"]).status_code == 200
    again = redeem(client, second, code=data["manual_code"])
    assert again.status_code == 409
    assert again.get_json()["error"]["code"] == "invitation_used"


def test_expired_invitation_rejected_server_side(client, clock):
    elder = register(client, "elder")
    caregiver = register(client, "caregiver")
    data = create_invitation(client, elder)
    clock.advance(seconds=601)
    response = redeem(client, caregiver, token=data["qr_payload"])
    assert response.status_code == 410
    assert response.get_json()["error"]["code"] == "invitation_expired"
    current = client.get("/api/v1/pairing/invitations/current", headers=elder["headers"]).get_json()["data"]
    assert current["invitation"]["status"] == "expired"


def test_cancelled_invitation_rejected(client):
    elder = register(client, "elder")
    caregiver = register(client, "caregiver")
    data = create_invitation(client, elder)
    cancel = client.delete("/api/v1/pairing/invitations/current", headers=elder["headers"])
    assert cancel.get_json()["data"] == {"cancelled": True}
    response = redeem(client, caregiver, token=data["qr_payload"])
    assert response.status_code == 410
    assert response.get_json()["error"]["code"] == "invitation_cancelled"


def test_regenerate_invalidates_previous_and_keeps_one_active(app, client):
    elder = register(client, "elder")
    caregiver = register(client, "caregiver")
    old = create_invitation(client, elder)
    new = create_invitation(client, elder)
    assert redeem(client, caregiver, token=old["qr_payload"]).get_json()["error"]["code"] == "invitation_cancelled"
    assert redeem(client, caregiver, token=new["qr_payload"]).status_code == 200
    with app.app_context():
        assert PairingInvitation.query.filter_by(elder_user_id=elder["id"], status="active").count() == 0


def test_database_enforces_single_active_invitation(app, client):
    elder = register(client, "elder")
    create_invitation(client, elder)
    with app.app_context():
        row = PairingInvitation.query.one()
        try:
            db.session.add(
                PairingInvitation(
                    elder_user_id=elder["id"], token_hash="x" * 64, code_hash="y" * 64,
                    status="active", expires_at=row.expires_at,
                )
            )
            db.session.commit()
            raised = False
        except Exception:
            db.session.rollback()
            raised = True
    assert raised


def test_unauthenticated_and_wrong_role_cannot_pair(client):
    elder = register(client, "elder")
    data = create_invitation(client, elder)
    assert client.post("/api/v1/pairing/redeem", json={"token": data["qr_payload"]}).status_code == 401
    elder_attempt = client.post("/api/v1/pairing/redeem", json={"token": data["qr_payload"]}, headers=elder["headers"])
    assert elder_attempt.status_code == 403
    caregiver = register(client, "caregiver")
    assert client.post("/api/v1/pairing/invitations", headers=caregiver["headers"]).status_code == 403
    assert client.post("/api/v1/pairing/invitations").status_code == 401


def test_invalid_code_and_token(client):
    caregiver = register(client, "caregiver")
    assert redeem(client, caregiver, code="ABCDEFGH").get_json()["error"]["code"] == "invitation_invalid"
    assert redeem(client, caregiver, token="not a token").status_code == 404
    assert redeem(client, caregiver, code="abc").status_code == 422
    assert redeem(client, caregiver).status_code == 422


def test_manual_code_attempts_are_rate_limited(app, client, clock):
    elder = register(client, "elder")
    caregiver = register(client, "caregiver")
    valid = create_invitation(client, elder)
    for _ in range(app.config["PAIRING_MAX_FAILED_ATTEMPTS"]):
        assert redeem(client, caregiver, code="ZZZZZZZZ").status_code == 404
    blocked = redeem(client, caregiver, code=valid["manual_code"])
    assert blocked.status_code == 429
    assert blocked.get_json()["error"]["code"] == "too_many_attempts"

    clock.advance(seconds=app.config["PAIRING_ATTEMPT_WINDOW_SECONDS"] + 1)
    fresh = create_invitation(client, elder)
    assert redeem(client, caregiver, code=fresh["manual_code"]).status_code == 200


def test_already_linked_does_not_consume_invitation(client):
    elder = register(client, "elder")
    first, second = register(client, "caregiver"), register(client, "caregiver")
    link(client, elder, first)
    data = create_invitation(client, elder)
    response = redeem(client, first, token=data["qr_payload"])
    assert response.status_code == 409
    assert response.get_json()["error"]["code"] == "already_linked"
    assert redeem(client, second, token=data["qr_payload"]).status_code == 200


def test_many_to_many_links(client):
    elder_a, elder_b = register(client, "elder", name="فاطمة"), register(client, "elder", name="محمود")
    sara, omar = register(client, "caregiver"), register(client, "caregiver")
    link(client, elder_a, sara)
    link(client, elder_a, omar)
    link(client, elder_b, sara)

    sara_elders = client.get("/api/v1/caregivers/me/elders", headers=sara["headers"]).get_json()["data"]["elders"]
    assert {e["id"] for e in sara_elders} == {elder_a["id"], elder_b["id"]}
    team_a = client.get("/api/v1/elders/me/caregivers", headers=elder_a["headers"]).get_json()["data"]["caregivers"]
    assert {c["id"] for c in team_a} == {sara["id"], omar["id"]}


def test_relinking_after_removal_reactivates_single_link(app, client):
    elder = register(client, "elder")
    caregiver = register(client, "caregiver")
    link(client, elder, caregiver)
    client.delete(f"/api/v1/elders/me/caregivers/{caregiver['id']}", headers=elder["headers"])
    link(client, elder, caregiver)
    with app.app_context():
        rows = CaregiverLink.query.filter_by(elder_user_id=elder["id"]).all()
        assert len(rows) == 1 and rows[0].removed_at is None


def test_concurrent_redeem_consumes_once(tmp_path):
    db_path = tmp_path / "race.db"
    app = create_app(
        {
            "TESTING": True,
            "SQLALCHEMY_DATABASE_URI": f"sqlite:///{db_path.as_posix()}",
            "SQLALCHEMY_ENGINE_OPTIONS": {"connect_args": {"check_same_thread": False, "timeout": 15}},
            "PUSH_GATEWAY": None,
        }
    )
    setup = app.test_client()
    elder = register(setup, "elder")
    caregivers = [register(setup, "caregiver") for _ in range(6)]
    token = create_invitation(setup, elder)["qr_payload"]

    barrier = threading.Barrier(len(caregivers))
    results: list[int] = []
    lock = threading.Lock()

    def attempt(caregiver):
        client = app.test_client()
        barrier.wait()
        status = client.post("/api/v1/pairing/redeem", json={"token": token}, headers=bearer(caregiver["headers"]["Authorization"].split()[1])).status_code
        with lock:
            results.append(status)

    threads = [threading.Thread(target=attempt, args=(c,)) for c in caregivers]
    for t in threads:
        t.start()
    for t in threads:
        t.join()

    assert sorted(results).count(200) == 1
    assert all(code == 409 for code in results if code != 200), results
    with app.app_context():
        assert db.session.execute(text("SELECT COUNT(*) FROM caregiver_links")).scalar() == 1
        db.session.remove()
        db.engine.dispose()


def test_invitation_status_never_exposes_secrets_and_is_elder_only(client):
    elder = register(client, "elder")
    caregiver = register(client, "caregiver")
    data = create_invitation(client, elder)

    response = client.get("/api/v1/pairing/invitations/current", headers=elder["headers"])
    assert response.status_code == 200
    raw = response.get_data(as_text=True)
    assert data["qr_payload"] not in raw
    assert data["manual_code"] not in raw

    body = response.get_json()["data"]
    assert set(body) == {"invitation", "server_time"}
    assert set(body["invitation"]) == {
        "id",
        "status",
        "created_at",
        "expires_at",
        "consumed_at",
        "consumed_by",
    }

    forbidden = client.get("/api/v1/pairing/invitations/current", headers=caregiver["headers"])
    assert forbidden.status_code == 403
    assert forbidden.get_json()["error"]["code"] == "forbidden_role"
