import itsdangerous
import time

from conftest import bearer, next_phone, register

from evivor_api.extensions import db
from evivor_api.models import ElderProfile, User


def test_register_caregiver_returns_session_and_hashes_password(app, client):
    caregiver = register(client, "caregiver", email="Sara@Example.com", phone="0101 234 5678")
    data = caregiver["data"]
    assert data["user"]["role"] == "caregiver"
    assert data["user"]["phone"] == "+201012345678"
    assert data["user"]["email"] == "sara@example.com"
    assert "password" not in str(data["user"]).lower()
    assert data["tokens"]["token_type"] == "Bearer"
    with app.app_context():
        user = db.session.get(User, caregiver["id"])
        assert user.password_hash != caregiver["password"]
        assert user.password_hash.startswith("scrypt:")


def test_register_elder_with_medical_profile(app, client):
    elder = register(
        client,
        "elder",
        profile={
            "date_of_birth": "1950-03-10",
            "blood_type": "A+",
            "allergies": "البنسلين",
            "chronic_conditions": "سكر",
            "emergency_contact_name": "أحمد",
            "emergency_contact_phone": "01111111111",
        },
    )
    profile = elder["data"]["elder_profile"]
    assert profile["blood_type"] == "A+"
    assert profile["age_years"] == 76
    assert profile["emergency_contact"] == {"name": "أحمد", "phone": "+201111111111"}
    with app.app_context():
        assert db.session.get(ElderProfile, elder["id"]).allergies == "البنسلين"


def test_caregiver_registration_ignores_medical_fields(app, client):
    caregiver = register(client, "caregiver", profile={"blood_type": "A+"})
    assert "elder_profile" not in caregiver["data"]
    with app.app_context():
        assert db.session.get(ElderProfile, caregiver["id"]) is None


def test_register_validation_errors(client):
    response = client.post(
        "/api/v1/auth/register",
        json={"role": "caregiver", "full_name": "", "phone": "12", "password": "short"},
    )
    assert response.status_code == 422
    fields = response.get_json()["error"]["details"]["fields"]
    assert fields == {"full_name": "required", "phone": "invalid_phone", "password": "too_short"}

    response = client.post(
        "/api/v1/auth/register",
        json={"role": "elder", "full_name": "فاطمة", "phone": next_phone(), "password": "1234",
              "profile": {"blood_type": "Z", "age_years": 300}},
    )
    fields = response.get_json()["error"]["details"]["fields"]
    assert fields["password"] == "too_short"
    assert fields["profile.blood_type"] == "invalid_blood_type"
    assert fields["profile.age_years"] == "invalid_age"

    assert client.post("/api/v1/auth/register", json={"role": "admin"}).status_code == 422
    assert client.post("/api/v1/auth/register", data="nope", content_type="text/plain").status_code == 400


def test_duplicate_phone_is_rejected(client):
    phone = next_phone()
    register(client, "elder", phone=phone)
    response = client.post(
        "/api/v1/auth/register",
        json={"role": "caregiver", "full_name": "سارة", "phone": phone, "password": "caregiver-pass"},
    )
    assert response.status_code == 409
    assert response.get_json()["error"]["code"] == "phone_taken"


def test_login_me_and_generic_failure(client):
    elder = register(client, "elder")
    response = client.post("/api/v1/auth/login", json={"phone": elder["phone"], "password": elder["password"]})
    assert response.status_code == 200
    data = response.get_json()["data"]
    assert data["user"]["role"] == "elder"

    me = client.get("/api/v1/auth/me", headers=bearer(data["tokens"]["access_token"]))
    assert me.status_code == 200
    assert me.get_json()["data"]["user"]["id"] == elder["id"]
    assert "elder_profile" in me.get_json()["data"]

    wrong = client.post("/api/v1/auth/login", json={"phone": elder["phone"], "password": "999999"})
    unknown = client.post("/api/v1/auth/login", json={"phone": next_phone(), "password": "999999"})
    assert wrong.status_code == unknown.status_code == 401
    assert wrong.get_json() == unknown.get_json()


def test_login_rate_limited(app, client, clock):
    elder = register(client, "elder")
    limit = app.config["LOGIN_MAX_FAILED_ATTEMPTS"]
    for _ in range(limit):
        assert client.post("/api/v1/auth/login", json={"phone": elder["phone"], "password": "wrong1"}).status_code == 401
    blocked = client.post("/api/v1/auth/login", json={"phone": elder["phone"], "password": elder["password"]})
    assert blocked.status_code == 429
    clock.advance(seconds=app.config["LOGIN_ATTEMPT_WINDOW_SECONDS"] + 1)
    assert client.post("/api/v1/auth/login", json={"phone": elder["phone"], "password": elder["password"]}).status_code == 200


def test_me_requires_valid_token(client):
    assert client.get("/api/v1/auth/me").status_code == 401
    assert client.get("/api/v1/auth/me", headers=bearer("garbage")).get_json()["error"]["code"] == "unauthenticated"


def test_expired_access_token(client, monkeypatch):
    caregiver = register(client, "caregiver")
    real = itsdangerous.timed.TimestampSigner.get_timestamp
    monkeypatch.setattr(itsdangerous.timed.TimestampSigner, "get_timestamp", lambda self: int(time.time()) + 3600)
    response = client.get("/api/v1/auth/me", headers=caregiver["headers"])
    assert response.status_code == 401
    assert response.get_json()["error"]["code"] == "token_expired"
    monkeypatch.setattr(itsdangerous.timed.TimestampSigner, "get_timestamp", real)


def test_refresh_rotates_and_detects_reuse(client):
    caregiver = register(client, "caregiver")
    first = caregiver["tokens"]["refresh_token"]
    response = client.post("/api/v1/auth/refresh", json={"refresh_token": first})
    assert response.status_code == 200
    second = response.get_json()["data"]["tokens"]
    assert second["refresh_token"] != first

    # Replaying the rotated-out token revokes the whole session.
    replay = client.post("/api/v1/auth/refresh", json={"refresh_token": first})
    assert replay.status_code == 401
    assert client.post("/api/v1/auth/refresh", json={"refresh_token": second["refresh_token"]}).status_code == 401
    assert client.get("/api/v1/auth/me", headers=bearer(second["access_token"])).status_code == 401


def test_refresh_session_expires(app, client, clock):
    caregiver = register(client, "caregiver")
    clock.advance(seconds=app.config["REFRESH_TOKEN_TTL_SECONDS"] + 1)
    response = client.post("/api/v1/auth/refresh", json={"refresh_token": caregiver["tokens"]["refresh_token"]})
    assert response.status_code == 401


def test_logout_revokes_immediately(client):
    caregiver = register(client, "caregiver")
    assert client.post("/api/v1/auth/logout", headers=caregiver["headers"]).status_code == 200
    assert client.get("/api/v1/auth/me", headers=caregiver["headers"]).status_code == 401
    refresh = client.post("/api/v1/auth/refresh", json={"refresh_token": caregiver["tokens"]["refresh_token"]})
    assert refresh.status_code == 401


def test_sessions_are_independent_per_installation(client):
    caregiver = register(client, "caregiver")
    other = client.post("/api/v1/auth/login", json={"phone": caregiver["phone"], "password": caregiver["password"]})
    other_headers = bearer(other.get_json()["data"]["tokens"]["access_token"])
    client.post("/api/v1/auth/logout", headers=caregiver["headers"])
    assert client.get("/api/v1/auth/me", headers=other_headers).status_code == 200
