"""Personal baseline: aggregate-only movement reference profiles per elder.

This module is intentionally separate from fall detection. It never reads or writes
the embedded model, never changes thresholds, and never suppresses an alert. Only
aggregate statistics are persisted; raw sensor samples are folded in memory and
discarded immediately.
"""

import copy
import hashlib
import json
from datetime import datetime, timedelta

from flask import current_app
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError

from .errors import ApiError
from .extensions import db
from .models import (
    BASELINE_PROFILE_ACTIVE,
    BASELINE_PROFILE_SUPERSEDED,
    BASELINE_SESSION_ACTIVE,
    BASELINE_SESSION_CANCELLED,
    BASELINE_SESSION_COMPLETED,
    BASELINE_SESSION_EXPIRED,
    BaselineBatch,
    BaselineProfile,
    BaselineSession,
)
from .timeutil import utcnow

CHANNELS = ("ax", "ay", "az", "gx", "gy", "gz")

BATCH_RECORDED = "recorded"
BATCH_DUPLICATE = "duplicate"
BATCH_CONFLICT = "conflict"


def _empty_channels() -> dict:
    return {
        name: {"count": 0, "sum": 0.0, "sumsq": 0.0, "min": None, "max": None}
        for name in CHANNELS
    }


def _empty_stats() -> dict:
    return {"samples": 0, "channels": _empty_channels()}


def start_session(
    *,
    elder_id: str,
    activity: str,
    consent_version: str,
    created_by: str,
    device_id: str | None = None,
    target_samples: int | None = None,
) -> BaselineSession:
    """Open a calibration session, retiring any session already active for this elder."""
    now = utcnow()
    for stale in BaselineSession.query.filter_by(
        elder_user_id=elder_id, status=BASELINE_SESSION_ACTIVE
    ).all():
        stale.status = BASELINE_SESSION_CANCELLED
    db.session.flush()

    session = BaselineSession(
        elder_user_id=elder_id,
        device_id=device_id,
        activity=activity,
        status=BASELINE_SESSION_ACTIVE,
        target_samples=target_samples or current_app.config["BASELINE_MIN_SAMPLES"],
        received_samples=0,
        consent_version=consent_version,
        created_by_user_id=created_by,
        stats_json=_empty_stats(),
        created_at=now,
        started_at=now,
        expires_at=now + timedelta(seconds=current_app.config["BASELINE_SESSION_TTL_SECONDS"]),
    )
    db.session.add(session)
    db.session.commit()
    return session


def expire_stale_sessions(elder_id: str, now: datetime | None = None) -> None:
    """Mark overdue active sessions as expired so they stop accepting samples."""
    now = now or utcnow()
    changed = False
    for session in BaselineSession.query.filter_by(
        elder_user_id=elder_id, status=BASELINE_SESSION_ACTIVE
    ).all():
        if session.expires_at <= now:
            session.status = BASELINE_SESSION_EXPIRED
            changed = True
    if changed:
        db.session.commit()


def record_batch(session: BaselineSession, samples: list[dict]) -> BaselineSession:
    """Fold validated 6-channel samples into the session's running per-channel aggregates.

    ``samples`` are pre-validated dicts containing ax, ay, az, gx, gy, gz as floats.
    A deep copy is written back so SQLAlchemy persists the JSON change.
    """
    stats = copy.deepcopy(session.stats_json) or _empty_stats()
    channels = stats.setdefault("channels", _empty_channels())
    for sample in samples:
        for name in CHANNELS:
            value = float(sample[name])
            agg = channels.setdefault(name, {"count": 0, "sum": 0.0, "sumsq": 0.0, "min": None, "max": None})
            agg["count"] += 1
            agg["sum"] += value
            agg["sumsq"] += value * value
            if agg["min"] is None or value < agg["min"]:
                agg["min"] = value
            if agg["max"] is None or value > agg["max"]:
                agg["max"] = value
    stats["samples"] = int(stats.get("samples", 0)) + len(samples)
    session.stats_json = stats
    session.received_samples = int(session.received_samples or 0) + len(samples)
    return session


def payload_fingerprint(activity: str, samples: list[dict]) -> str:
    """Stable hash of a batch payload so a retry can be told apart from new content."""
    canonical = json.dumps(
        {"activity": activity, "samples": samples},
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=False,
    )
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def _classify(receipt: BaselineBatch, payload_hash: str) -> tuple[str, int]:
    if receipt.payload_hash == payload_hash:
        return BATCH_DUPLICATE, int(receipt.accepted_samples or 0)
    return BATCH_CONFLICT, int(receipt.accepted_samples or 0)


def record_batch_once(
    session: BaselineSession, batch_id: str, payload_hash: str, samples: list[dict]
) -> tuple[str, int]:
    """Fold a device batch into the session exactly once.

    The aggregate update and the batch receipt are written in a single transaction so
    a transient failure cannot leave a half-applied batch behind. Returns
    ``(outcome, accepted_samples)`` where outcome is one of ``BATCH_RECORDED``,
    ``BATCH_DUPLICATE`` or ``BATCH_CONFLICT``.
    """
    existing = BaselineBatch.query.filter_by(session_id=session.id, batch_id=batch_id).first()
    if existing is not None:
        return _classify(existing, payload_hash)

    record_batch(session, samples)
    db.session.add(
        BaselineBatch(
            session_id=session.id,
            batch_id=batch_id,
            payload_hash=payload_hash,
            accepted_samples=len(samples),
            created_at=utcnow(),
        )
    )
    try:
        db.session.commit()
    except IntegrityError:
        # A concurrent upload of the same batch won the unique (session_id, batch_id)
        # race; discard our aggregate update and read the persisted receipt instead.
        db.session.rollback()
        winner = BaselineBatch.query.filter_by(session_id=session.id, batch_id=batch_id).first()
        if winner is None:
            raise
        return _classify(winner, payload_hash)
    return BATCH_RECORDED, len(samples)


def _summarize(stats: dict | None) -> dict:
    """Reduce running sums to mean/std/min/max. Sums are never stored."""
    stats = stats or _empty_stats()
    channels_out: dict = {}
    for name, agg in (stats.get("channels") or {}).items():
        count = int(agg.get("count", 0))
        if count <= 0:
            continue
        mean = agg["sum"] / count
        variance = max(agg["sumsq"] / count - mean * mean, 0.0)
        channels_out[name] = {
            "count": count,
            "mean": round(mean, 6),
            "std": round(variance ** 0.5, 6),
            "min": round(agg["min"], 6) if agg["min"] is not None else None,
            "max": round(agg["max"], 6) if agg["max"] is not None else None,
        }
    return {"samples": int(stats.get("samples", 0)), "channels": channels_out}


def finalize(session: BaselineSession) -> BaselineProfile:
    """Close a session and write a new active profile for its activity.

    Any previously active profile for the same (elder, activity) is superseded; the
    new profile keeps a ``superseded_by`` link so the version chain stays auditable.

    The sample minimum is enforced here as well as at the route so a direct caller
    cannot create a reference profile from an under-filled session.
    """
    if int(session.received_samples or 0) < int(session.target_samples):
        raise ApiError(
            409,
            "baseline_samples_insufficient",
            "Baseline session has not received enough samples",
        )

    now = utcnow()
    previous = BaselineProfile.query.filter_by(
        elder_user_id=session.elder_user_id,
        activity=session.activity,
        status=BASELINE_PROFILE_ACTIVE,
    ).first()

    version = (
        db.session.query(func.max(BaselineProfile.version))
        .filter(BaselineProfile.elder_user_id == session.elder_user_id)
        .scalar()
        or 0
    ) + 1

    profile = BaselineProfile(
        elder_user_id=session.elder_user_id,
        version=version,
        status=BASELINE_PROFILE_ACTIVE,
        activity=session.activity,
        stats_json=_summarize(session.stats_json),
        samples_used=int(session.received_samples or 0),
        algorithm_version=current_app.config["BASELINE_ALGORITHM_VERSION"],
        computed_at=now,
    )
    if previous is not None:
        previous.status = BASELINE_PROFILE_SUPERSEDED
        # Release the active slot before inserting the replacement: the partial unique
        # index allows only one active profile per (elder, activity) at a time.
        db.session.flush()
    db.session.add(profile)
    db.session.flush()
    if previous is not None:
        # profile.id is only assigned on flush; link the version chain afterwards.
        previous.superseded_by = profile.id
    session.status = BASELINE_SESSION_COMPLETED
    session.completed_at = now
    db.session.commit()
    return profile


def active_session(elder_id: str) -> BaselineSession | None:
    return BaselineSession.query.filter_by(elder_user_id=elder_id, status=BASELINE_SESSION_ACTIVE).first()


def active_profiles(elder_id: str) -> list[BaselineProfile]:
    return (
        BaselineProfile.query.filter_by(elder_user_id=elder_id, status=BASELINE_PROFILE_ACTIVE)
        .order_by(BaselineProfile.computed_at.asc())
        .all()
    )
