import os
from datetime import datetime, timedelta, timezone
from itertools import count

import pytest
from sqlalchemy.pool import StaticPool

os.environ.setdefault("SECRET_KEY", "test-secret-key-not-for-production")

from evivor_api import create_app  # noqa: E402
from evivor_api.extensions import db  # noqa: E402
from evivor_api.push import PushTicket  # noqa: E402


class Clock:
    def __init__(self):
        self.now = datetime(2026, 11, 21, 9, 0, 0, tzinfo=timezone.utc)

    def __call__(self):
        return self.now

    def advance(self, **kwargs):
        self.now += timedelta(**kwargs)


class FakePushGateway:
    def __init__(self):
        self.sent: list[dict] = []
        self.errors: dict[str, str] = {}
        self.raise_error: Exception | None = None

    def send(self, messages):
        if self.raise_error is not None:
            raise self.raise_error
        self.sent.extend(messages)
        return [
            PushTicket(token=m["to"], ok=m["to"] not in self.errors, error=self.errors.get(m["to"]))
            for m in messages
        ]


@pytest.fixture
def clock():
    return Clock()


@pytest.fixture
def push():
    return FakePushGateway()


@pytest.fixture
def app(clock, push):
    app = create_app(
        {
            "TESTING": True,
            "SQLALCHEMY_DATABASE_URI": "sqlite://",
            "SQLALCHEMY_ENGINE_OPTIONS": {"poolclass": StaticPool, "connect_args": {"check_same_thread": False}},
            "CLOCK": clock,
            "PUSH_GATEWAY": push,
        }
    )
    yield app
    with app.app_context():
        db.session.remove()
        db.drop_all()


@pytest.fixture
def client(app):
    return app.test_client()


_phones = count(1)


def next_phone() -> str:
    return f"010{next(_phones):08d}"


def bearer(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


def register(client, role: str, *, name: str | None = None, phone: str | None = None, password: str | None = None, **extra):
    body = {
        "role": role,
        "full_name": name or ("فاطمة محمود" if role == "elder" else "سارة أحمد"),
        "phone": phone or next_phone(),
        "password": password or ("123456" if role == "elder" else "caregiver-pass"),
        **extra,
    }
    response = client.post("/api/v1/auth/register", json=body)
    assert response.status_code == 201, response.get_json()
    data = response.get_json()["data"]
    return {
        "id": data["user"]["id"],
        "phone": data["user"]["phone"],
        "password": body["password"],
        "headers": bearer(data["tokens"]["access_token"]),
        "tokens": data["tokens"],
        "data": data,
    }


def create_invitation(client, elder) -> dict:
    response = client.post("/api/v1/pairing/invitations", headers=elder["headers"])
    assert response.status_code == 201, response.get_json()
    return response.get_json()["data"]


def link(client, elder, caregiver) -> None:
    invitation = create_invitation(client, elder)
    response = client.post("/api/v1/pairing/redeem", json={"token": invitation["qr_payload"]}, headers=caregiver["headers"])
    assert response.status_code == 200, response.get_json()


@pytest.fixture
def make_user(client):
    def _make(role: str, **kwargs):
        return register(client, role, **kwargs)

    return _make
