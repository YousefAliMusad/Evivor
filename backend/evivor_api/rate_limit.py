from datetime import timedelta

from flask import current_app

from .extensions import db
from .models import RateLimitEvent
from .timeutil import utcnow


def _window_start(window_seconds: int):
    return utcnow() - timedelta(seconds=window_seconds)


def failures(scope: str, key: str, window_seconds: int) -> int:
    return RateLimitEvent.query.filter(
        RateLimitEvent.scope == scope,
        RateLimitEvent.key == key,
        RateLimitEvent.created_at > _window_start(window_seconds),
    ).count()


def is_limited(scope: str, keys: list[str], max_failures: int, window_seconds: int) -> bool:
    return any(failures(scope, key, window_seconds) >= max_failures for key in keys)


def record_failure(scope: str, keys: list[str]) -> None:
    """Commits independently so failures persist even when the caller's transaction is rolled back."""
    now = utcnow()
    for key in keys:
        db.session.add(RateLimitEvent(scope=scope, key=key, created_at=now))
    db.session.commit()


def clear(scope: str, key: str) -> None:
    RateLimitEvent.query.filter_by(scope=scope, key=key).delete()


def prune(older_than_seconds: int | None = None) -> int:
    window = older_than_seconds or 24 * 3600
    deleted = RateLimitEvent.query.filter(RateLimitEvent.created_at < _window_start(window)).delete()
    db.session.commit()
    return deleted


def pairing_limits() -> tuple[int, int]:
    cfg = current_app.config
    return cfg["PAIRING_MAX_FAILED_ATTEMPTS"], cfg["PAIRING_ATTEMPT_WINDOW_SECONDS"]


def login_limits() -> tuple[int, int]:
    cfg = current_app.config
    return cfg["LOGIN_MAX_FAILED_ATTEMPTS"], cfg["LOGIN_ATTEMPT_WINDOW_SECONDS"]
