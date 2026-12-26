import uuid
from datetime import date, datetime, timezone

from sqlalchemy import CheckConstraint, Index, UniqueConstraint
from sqlalchemy.types import DateTime, TypeDecorator

from .extensions import db
from .timeutil import utcnow


class UTCDateTime(TypeDecorator):
    """Stores naive UTC in the database and always returns timezone-aware UTC values."""

    impl = DateTime
    cache_ok = True

    def process_bind_param(self, value, dialect):
        if value is None:
            return None
        if value.tzinfo is None:
            raise ValueError("naive datetimes are not allowed")
        return value.astimezone(timezone.utc).replace(tzinfo=None)

    def process_result_value(self, value, dialect):
        if value is None:
            return None
        return value.replace(tzinfo=timezone.utc)


def new_id() -> str:
    return uuid.uuid4().hex


ROLE_CAREGIVER = "caregiver"
ROLE_ELDER = "elder"
ROLES = (ROLE_CAREGIVER, ROLE_ELDER)

BLOOD_TYPES = ("A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-")

ALERT_FALL = "FALL"
ALERT_SOS = "SOS"
ALERT_DEVICE_OFFLINE = "DEVICE_OFFLINE"
ALERT_TYPES = (ALERT_FALL, ALERT_SOS, ALERT_DEVICE_OFFLINE)
LOCATION_STALE_AFTER_SECONDS = 5 * 60
MAX_TRUSTED_LOCATION_ACCURACY_M = 250.0

INVITATION_ACTIVE = "active"
INVITATION_CONSUMED = "consumed"
INVITATION_CANCELLED = "cancelled"
INVITATION_EXPIRED = "expired"

# Personal baseline (movement reference). Deliberately separate from fall detection:
# it never feeds the embedded model and never suppresses an alert.
BASELINE_ACTIVITIES = ("standing", "sitting", "walking", "sit_stand", "daily")

BASELINE_SESSION_ACTIVE = "active"
BASELINE_SESSION_COMPLETED = "completed"
BASELINE_SESSION_CANCELLED = "cancelled"
BASELINE_SESSION_EXPIRED = "expired"
BASELINE_SESSION_STATUSES = (
    BASELINE_SESSION_ACTIVE,
    BASELINE_SESSION_COMPLETED,
    BASELINE_SESSION_CANCELLED,
    BASELINE_SESSION_EXPIRED,
)

BASELINE_PROFILE_ACTIVE = "active"
BASELINE_PROFILE_SUPERSEDED = "superseded"
BASELINE_PROFILE_STATUSES = (BASELINE_PROFILE_ACTIVE, BASELINE_PROFILE_SUPERSEDED)


class User(db.Model):
    __tablename__ = "users"

    id = db.Column(db.String(32), primary_key=True, default=new_id)
    role = db.Column(db.String(16), nullable=False)
    full_name = db.Column(db.String(120), nullable=False)
    phone = db.Column(db.String(20), nullable=False, unique=True)
    email = db.Column(db.String(254), nullable=True)
    password_hash = db.Column(db.String(255), nullable=False)
    created_at = db.Column(UTCDateTime, nullable=False, default=utcnow)

    elder_profile = db.relationship("ElderProfile", uselist=False, back_populates="user")
    caregiver_profile = db.relationship("CaregiverProfile", uselist=False, back_populates="user")

    __table_args__ = (CheckConstraint("role IN ('caregiver', 'elder')", name="ck_users_role"),)


class ElderProfile(db.Model):
    __tablename__ = "elder_profiles"

    user_id = db.Column(db.String(32), db.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    date_of_birth = db.Column(db.Date, nullable=True)
    age_years = db.Column(db.Integer, nullable=True)
    blood_type = db.Column(db.String(3), nullable=True)
    allergies = db.Column(db.Text, nullable=True)
    chronic_conditions = db.Column(db.Text, nullable=True)
    medical_notes = db.Column(db.Text, nullable=True)
    emergency_contact_name = db.Column(db.String(120), nullable=True)
    emergency_contact_phone = db.Column(db.String(20), nullable=True)
    # Latest genuine location reported by the elder's phone. Used to attach location
    # context to fall alerts. Null when the elder has never shared a fix.
    location_lat = db.Column(db.Float, nullable=True)
    location_lon = db.Column(db.Float, nullable=True)
    location_accuracy_m = db.Column(db.Float, nullable=True)
    location_captured_at = db.Column(UTCDateTime, nullable=True)
    location_source = db.Column(db.String(16), nullable=True)

    user = db.relationship("User", back_populates="elder_profile")

    def current_age(self, today: date) -> int | None:
        if self.date_of_birth is not None:
            dob = self.date_of_birth
            return today.year - dob.year - ((today.month, today.day) < (dob.month, dob.day))
        return self.age_years


class CaregiverProfile(db.Model):
    __tablename__ = "caregiver_profiles"

    user_id = db.Column(db.String(32), db.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    avatar_url = db.Column(db.String(500), nullable=True)

    user = db.relationship("User", back_populates="caregiver_profile")


class CaregiverLink(db.Model):
    __tablename__ = "caregiver_links"

    id = db.Column(db.String(32), primary_key=True, default=new_id)
    elder_user_id = db.Column(db.String(32), db.ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    caregiver_user_id = db.Column(db.String(32), db.ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    invitation_id = db.Column(db.String(32), db.ForeignKey("pairing_invitations.id"), nullable=True)
    linked_at = db.Column(UTCDateTime, nullable=False, default=utcnow)
    removed_at = db.Column(UTCDateTime, nullable=True)

    elder = db.relationship("User", foreign_keys=[elder_user_id])
    caregiver = db.relationship("User", foreign_keys=[caregiver_user_id])

    __table_args__ = (UniqueConstraint("elder_user_id", "caregiver_user_id", name="uq_link_pair"),)


class Device(db.Model):
    __tablename__ = "devices"

    id = db.Column(db.String(32), primary_key=True, default=new_id)
    elder_user_id = db.Column(
        db.String(32),
        db.ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
        unique=True,
    )
    serial = db.Column(db.String(64), nullable=False, unique=True)
    display_name = db.Column(db.String(80), nullable=False, default="EVIVor wearable")
    model = db.Column(db.String(80), nullable=False, default="EVIVor Pico 2 W")
    firmware_version = db.Column(db.String(40), nullable=True)
    battery_percent = db.Column(db.Integer, nullable=True)
    api_key_hash = db.Column(db.String(64), nullable=False, unique=True)
    status = db.Column(db.String(16), nullable=False, default="unknown")
    last_seen_at = db.Column(UTCDateTime, nullable=True)
    created_at = db.Column(UTCDateTime, nullable=False, default=utcnow)

    __table_args__ = (CheckConstraint("status IN ('unknown', 'online', 'offline')", name="ck_devices_status"),)


class VitalReading(db.Model):
    __tablename__ = "vital_readings"

    id = db.Column(db.String(32), primary_key=True, default=new_id)
    elder_user_id = db.Column(db.String(32), db.ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    device_id = db.Column(db.String(32), db.ForeignKey("devices.id", ondelete="SET NULL"), nullable=True)
    recorded_at = db.Column(UTCDateTime, nullable=False)
    heart_rate_bpm = db.Column(db.Integer, nullable=True)
    spo2_percent = db.Column(db.Integer, nullable=True)
    body_temperature_c = db.Column(db.Float, nullable=True)
    source = db.Column(db.String(16), nullable=False, default="device")

    __table_args__ = (Index("ix_readings_elder_time", "elder_user_id", "recorded_at"),)


class Alert(db.Model):
    __tablename__ = "alerts"

    id = db.Column(db.String(32), primary_key=True, default=new_id)
    elder_user_id = db.Column(db.String(32), db.ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    device_id = db.Column(db.String(32), db.ForeignKey("devices.id", ondelete="SET NULL"), nullable=True)
    type = db.Column(db.String(20), nullable=False)
    source = db.Column(db.String(16), nullable=False)
    client_event_id = db.Column(db.String(64), nullable=True)
    occurred_at = db.Column(UTCDateTime, nullable=False)
    created_at = db.Column(UTCDateTime, nullable=False, default=utcnow)
    location_lat = db.Column(db.Float, nullable=True)
    location_lon = db.Column(db.Float, nullable=True)
    location_accuracy_m = db.Column(db.Float, nullable=True)
    location_captured_at = db.Column(UTCDateTime, nullable=True)
    location_source = db.Column(db.String(16), nullable=True)
    location_status = db.Column(db.String(16), nullable=True)
    location_age_seconds = db.Column(db.Integer, nullable=True)
    push_retry_pending = db.Column(db.Boolean, nullable=False, default=False)
    push_retry_token_ids = db.Column(db.Text, nullable=True)
    acknowledged_at = db.Column(UTCDateTime, nullable=True)
    acknowledged_by_user_id = db.Column(db.String(32), db.ForeignKey("users.id", ondelete="SET NULL"), nullable=True)

    acknowledged_by = db.relationship("User", foreign_keys=[acknowledged_by_user_id])

    __table_args__ = (
        CheckConstraint("type IN ('FALL', 'SOS', 'DEVICE_OFFLINE')", name="ck_alerts_type"),
        UniqueConstraint("device_id", "client_event_id", name="uq_alert_device_event"),
        Index("ix_alerts_elder_time", "elder_user_id", "occurred_at"),
    )


class PairingInvitation(db.Model):
    __tablename__ = "pairing_invitations"

    id = db.Column(db.String(32), primary_key=True, default=new_id)
    elder_user_id = db.Column(db.String(32), db.ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    token_hash = db.Column(db.String(64), nullable=False, unique=True)
    code_hash = db.Column(db.String(64), nullable=False, unique=True)
    status = db.Column(db.String(16), nullable=False, default=INVITATION_ACTIVE)
    created_at = db.Column(UTCDateTime, nullable=False, default=utcnow)
    expires_at = db.Column(UTCDateTime, nullable=False)
    consumed_at = db.Column(UTCDateTime, nullable=True)
    consumed_by_user_id = db.Column(db.String(32), db.ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    cancelled_at = db.Column(UTCDateTime, nullable=True)

    consumed_by = db.relationship("User", foreign_keys=[consumed_by_user_id])

    __table_args__ = (
        CheckConstraint(
            "status IN ('active', 'consumed', 'cancelled', 'expired')", name="ck_invitations_status"
        ),
        # Database-level guarantee of at most one active invitation per elder.
        Index(
            "uq_invitation_active_per_elder",
            "elder_user_id",
            unique=True,
            sqlite_where=db.text("status = 'active'"),
            postgresql_where=db.text("status = 'active'"),
        ),
    )


class PushToken(db.Model):
    __tablename__ = "push_tokens"

    id = db.Column(db.String(32), primary_key=True, default=new_id)
    user_id = db.Column(db.String(32), db.ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    token = db.Column(db.String(255), nullable=False, unique=True)
    platform = db.Column(db.String(16), nullable=False, default="android")
    created_at = db.Column(UTCDateTime, nullable=False, default=utcnow)
    updated_at = db.Column(UTCDateTime, nullable=False, default=utcnow)
    disabled_at = db.Column(UTCDateTime, nullable=True)
    last_error = db.Column(db.String(120), nullable=True)


class RefreshSession(db.Model):
    __tablename__ = "refresh_sessions"

    id = db.Column(db.String(32), primary_key=True, default=new_id)
    user_id = db.Column(db.String(32), db.ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    token_hash = db.Column(db.String(64), nullable=False, unique=True)
    previous_token_hash = db.Column(db.String(64), nullable=True, index=True)
    created_at = db.Column(UTCDateTime, nullable=False, default=utcnow)
    last_used_at = db.Column(UTCDateTime, nullable=False, default=utcnow)
    expires_at = db.Column(UTCDateTime, nullable=False)
    revoked_at = db.Column(UTCDateTime, nullable=True)

    user = db.relationship("User")

    def is_active(self, now: datetime) -> bool:
        return self.revoked_at is None and self.expires_at > now


class RateLimitEvent(db.Model):
    """Failed attempts used for login and pairing-code throttling; shared across worker processes."""

    __tablename__ = "rate_limit_events"

    id = db.Column(db.Integer, primary_key=True, autoincrement=True)
    scope = db.Column(db.String(32), nullable=False)
    key = db.Column(db.String(128), nullable=False)
    created_at = db.Column(UTCDateTime, nullable=False, default=utcnow)

    __table_args__ = (Index("ix_rate_limit_lookup", "scope", "key", "created_at"),)


class BaselineSession(db.Model):
    """A single safe calibration session for one activity.

    Raw sensor samples are folded into ``stats_json`` in memory and never persisted;
    only running aggregates survive. This table is unrelated to alerts and the model.
    """

    __tablename__ = "baseline_sessions"

    id = db.Column(db.String(32), primary_key=True, default=new_id)
    elder_user_id = db.Column(db.String(32), db.ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    device_id = db.Column(db.String(32), db.ForeignKey("devices.id", ondelete="SET NULL"), nullable=True)
    activity = db.Column(db.String(20), nullable=False)
    status = db.Column(db.String(16), nullable=False, default=BASELINE_SESSION_ACTIVE)
    target_samples = db.Column(db.Integer, nullable=False, default=20)
    received_samples = db.Column(db.Integer, nullable=False, default=0)
    consent_version = db.Column(db.String(16), nullable=False)
    created_by_user_id = db.Column(db.String(32), db.ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    stats_json = db.Column(db.JSON, nullable=True)
    created_at = db.Column(UTCDateTime, nullable=False, default=utcnow)
    started_at = db.Column(UTCDateTime, nullable=False, default=utcnow)
    expires_at = db.Column(UTCDateTime, nullable=False)
    completed_at = db.Column(UTCDateTime, nullable=True)

    __table_args__ = (
        CheckConstraint(
            "activity IN ('standing', 'sitting', 'walking', 'sit_stand', 'daily')",
            name="ck_baseline_sessions_activity",
        ),
        CheckConstraint(
            "status IN ('active', 'completed', 'cancelled', 'expired')",
            name="ck_baseline_sessions_status",
        ),
        # At most one active calibration session per elder, mirroring the pairing invariant.
        Index(
            "uq_baseline_active_per_elder",
            "elder_user_id",
            unique=True,
            sqlite_where=db.text("status = 'active'"),
            postgresql_where=db.text("status = 'active'"),
        ),
    )


class BaselineProfile(db.Model):
    """An aggregate movement reference. One active profile per (elder, activity).

    Recalibration supersedes the previous profile for the same activity; profiles for
    other activities stay active. ``superseded_by`` keeps an auditable version chain.
    """

    __tablename__ = "baseline_profiles"

    id = db.Column(db.String(32), primary_key=True, default=new_id)
    elder_user_id = db.Column(db.String(32), db.ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    version = db.Column(db.Integer, nullable=False)
    status = db.Column(db.String(16), nullable=False, default=BASELINE_PROFILE_ACTIVE)
    activity = db.Column(db.String(20), nullable=False)
    stats_json = db.Column(db.JSON, nullable=True)
    samples_used = db.Column(db.Integer, nullable=False, default=0)
    algorithm_version = db.Column(db.String(16), nullable=False)
    computed_at = db.Column(UTCDateTime, nullable=False, default=utcnow)
    superseded_by = db.Column(db.String(32), db.ForeignKey("baseline_profiles.id", ondelete="SET NULL"), nullable=True)
    created_at = db.Column(UTCDateTime, nullable=False, default=utcnow)

    __table_args__ = (
        CheckConstraint(
            "status IN ('active', 'superseded')",
            name="ck_baseline_profiles_status",
        ),
        Index("ix_baseline_profiles_elder_activity", "elder_user_id", "activity", "status"),
        # At most one active reference profile per (elder, activity). Recalibration
        # supersedes the previous version before inserting the new one.
        Index(
            "uq_baseline_profile_active_per_activity",
            "elder_user_id",
            "activity",
            unique=True,
            sqlite_where=db.text("status = 'active'"),
            postgresql_where=db.text("status = 'active'"),
        ),
    )


class BaselineBatch(db.Model):
    """Idempotency receipt for one device sample batch.

    A device may resend a batch whose HTTP response was lost. The receipt records a
    payload fingerprint and the accepted sample count so a retry can be recognised
    without re-aggregating. Raw IMU samples are never persisted here (or anywhere).
    """

    __tablename__ = "baseline_batches"

    id = db.Column(db.String(32), primary_key=True, default=new_id)
    session_id = db.Column(
        db.String(32), db.ForeignKey("baseline_sessions.id", ondelete="CASCADE"), nullable=False
    )
    batch_id = db.Column(db.String(64), nullable=False)
    payload_hash = db.Column(db.String(64), nullable=False)
    accepted_samples = db.Column(db.Integer, nullable=False, default=0)
    created_at = db.Column(UTCDateTime, nullable=False, default=utcnow)

    __table_args__ = (UniqueConstraint("session_id", "batch_id", name="uq_baseline_batch"),)
