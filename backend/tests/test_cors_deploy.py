"""Deployment-facing checks: CORS preflight and health endpoint."""

from sqlalchemy.pool import StaticPool

from evivor_api import create_app
from evivor_api.extensions import db


def test_health_and_cors_preflight_default(client):
    health = client.get("/health")
    assert health.status_code == 200
    assert health.get_json()["data"]["status"] == "ok"
    assert "Access-Control-Allow-Origin" not in health.headers

    preflight = client.options(
        "/api/v1/device/heartbeat",
        headers={
            "Origin": "https://preview.example",
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "authorization,content-type",
        },
    )
    assert preflight.status_code == 200
    assert preflight.headers["Access-Control-Allow-Origin"] == "*"
    assert "POST" in preflight.headers["Access-Control-Allow-Methods"]
    assert "Authorization" in preflight.headers["Access-Control-Allow-Headers"]
    assert "Content-Type" in preflight.headers["Access-Control-Allow-Headers"]


def test_cors_allowlist():
    app = create_app(
        {
            "TESTING": True,
            "SQLALCHEMY_DATABASE_URI": "sqlite://",
            "SQLALCHEMY_ENGINE_OPTIONS": {
                "poolclass": StaticPool,
                "connect_args": {"check_same_thread": False},
            },
            "CORS_ORIGINS": "https://allowed.example, https://other.example/",
        }
    )
    try:
        client = app.test_client()
        allowed = client.get("/health", headers={"Origin": "https://allowed.example"})
        assert allowed.headers["Access-Control-Allow-Origin"] == "https://allowed.example"
        assert "Origin" in allowed.headers.get("Vary", "")

        denied = client.get("/health", headers={"Origin": "https://denied.example"})
        assert "Access-Control-Allow-Origin" not in denied.headers
    finally:
        with app.app_context():
            db.session.remove()
            db.drop_all()
