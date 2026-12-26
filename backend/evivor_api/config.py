import os
import secrets
import warnings


def _database_url() -> str:
    url = os.environ.get("DATABASE_URL", "").strip()
    if not url:
        return "sqlite:///evivor-dev.db"
    # Hosted PostgreSQL providers often hand out postgres:// URLs; SQLAlchemy needs the driver name.
    if url.startswith("postgres://"):
        url = "postgresql+psycopg://" + url[len("postgres://"):]
    elif url.startswith("postgresql://"):
        url = "postgresql+psycopg://" + url[len("postgresql://"):]
    return url


def _int_env(name: str, default: int) -> int:
    raw = os.environ.get(name)
    return int(raw) if raw else default


def load_config() -> dict:
    environment = os.environ.get("EVIVOR_ENV", "development")
    secret_key = os.environ.get("SECRET_KEY")
    if not secret_key:
        if environment == "production":
            raise RuntimeError("SECRET_KEY must be set when EVIVOR_ENV=production")
        warnings.warn("SECRET_KEY is not set; using an ephemeral key. Sessions will not survive restarts.")
        secret_key = secrets.token_urlsafe(48)

    return {
        "EVIVOR_ENV": environment,
        "SECRET_KEY": secret_key,
        "SQLALCHEMY_DATABASE_URI": _database_url(),
        "SQLALCHEMY_ENGINE_OPTIONS": {"pool_pre_ping": True},
        "MAX_CONTENT_LENGTH": 64 * 1024,
        "ACCESS_TOKEN_TTL_SECONDS": _int_env("ACCESS_TOKEN_TTL_SECONDS", 15 * 60),
        "REFRESH_TOKEN_TTL_SECONDS": _int_env("REFRESH_TOKEN_TTL_SECONDS", 30 * 24 * 3600),
        "PAIRING_INVITATION_TTL_SECONDS": _int_env("PAIRING_INVITATION_TTL_SECONDS", 10 * 60),
        "PAIRING_MAX_FAILED_ATTEMPTS": _int_env("PAIRING_MAX_FAILED_ATTEMPTS", 5),
        "PAIRING_ATTEMPT_WINDOW_SECONDS": _int_env("PAIRING_ATTEMPT_WINDOW_SECONDS", 10 * 60),
        "LOGIN_MAX_FAILED_ATTEMPTS": _int_env("LOGIN_MAX_FAILED_ATTEMPTS", 8),
        "LOGIN_ATTEMPT_WINDOW_SECONDS": _int_env("LOGIN_ATTEMPT_WINDOW_SECONDS", 15 * 60),
        "DEVICE_OFFLINE_AFTER_SECONDS": _int_env("DEVICE_OFFLINE_AFTER_SECONDS", 5 * 60),
        "BASELINE_SESSION_TTL_SECONDS": _int_env("BASELINE_SESSION_TTL_SECONDS", 15 * 60),
        "BASELINE_MIN_SAMPLES": _int_env("BASELINE_MIN_SAMPLES", 20),
        "BASELINE_ALGORITHM_VERSION": os.environ.get("BASELINE_ALGORITHM_VERSION", "v1"),
        "EXPO_PUSH_URL": os.environ.get("EXPO_PUSH_URL", "https://exp.host/--/api/v2/push/send"),
        "EXPO_ACCESS_TOKEN": os.environ.get("EXPO_ACCESS_TOKEN") or None,
        "PUSH_TIMEOUT_SECONDS": _int_env("PUSH_TIMEOUT_SECONDS", 10),
        # Comma-separated browser origins for the web preview; "*" allows any origin.
        # Native mobile requests do not send an Origin header and are unaffected.
        "CORS_ORIGINS": os.environ.get("CORS_ORIGINS", "*").strip() or "*",
        # Number of trusted reverse-proxy hops for client IP / scheme (e.g. 1 on Render/Fly/Railway).
        "PROXY_FIX_HOPS": _int_env("PROXY_FIX_HOPS", 0),
    }
