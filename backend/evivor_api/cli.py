import secrets
import time
from datetime import timedelta

import click
from flask import Flask

from . import rate_limit
from .alerts import detect_offline_devices
from .extensions import db
from .models import ALERT_FALL, ROLE_CAREGIVER, ROLE_ELDER, Alert, CaregiverLink, CaregiverProfile, Device, ElderProfile, User, VitalReading
from .security import hash_password, sha256_hex
from .timeutil import utcnow
from .validation import normalize_phone


def register_cli(app: Flask) -> None:
    @app.cli.command("init-db")
    def init_db():
        """Create all tables (no migrations yet)."""
        db.create_all()
        click.echo("Tables created.")

    @app.cli.command("create-device")
    @click.option("--elder-phone", required=True)
    @click.option("--serial", required=True)
    def create_device(elder_phone: str, serial: str):
        """Register the elder's wearable and print its API key once."""
        phone = normalize_phone(elder_phone)
        elder = User.query.filter_by(phone=phone, role=ROLE_ELDER).first() if phone else None
        if elder is None:
            raise click.ClickException("No elder account with that mobile number.")
        if Device.query.filter_by(elder_user_id=elder.id).first() is not None:
            raise click.ClickException("This elder already has a device.")
        key = secrets.token_urlsafe(32)
        db.session.add(Device(elder_user_id=elder.id, serial=serial, api_key_hash=sha256_hex(key)))
        db.session.commit()
        click.echo("Device registered. Store this key on the device; it is not shown again:")
        click.echo(key)

    @app.cli.command("check-offline")
    def check_offline():
        """Run one offline-detection pass."""
        alerts = detect_offline_devices()
        click.echo(f"{len(alerts)} DEVICE_OFFLINE alert(s) created.")

    @app.cli.command("monitor")
    @click.option("--interval", default=60, show_default=True, help="Seconds between passes.")
    def monitor(interval: int):
        """Run offline detection continuously (development / single-instance deployments)."""
        click.echo(f"Offline monitor running every {interval}s. Ctrl+C to stop.")
        while True:
            alerts = detect_offline_devices()
            if alerts:
                click.echo(f"{utcnow().isoformat()} - {len(alerts)} DEVICE_OFFLINE alert(s)")
            db.session.remove()
            time.sleep(interval)

    @app.cli.command("prune-rate-limits")
    def prune_rate_limits():
        click.echo(f"Deleted {rate_limit.prune()} old rate-limit events.")

    @app.cli.command("seed-demo")
    @click.option("--elder-phone", default="01000000001", show_default=True)
    @click.option("--caregiver-phone", default="01000000002", show_default=True)
    @click.option("--password", default="evivor-demo-1", show_default=True)
    def seed_demo(elder_phone: str, caregiver_phone: str, password: str):
        """Local demo accounts with readings and alerts marked source='demo' (not sensor data)."""
        now = utcnow()
        elder = _ensure_user(ROLE_ELDER, "فاطمة محمود", elder_phone, password)
        caregiver = _ensure_user(ROLE_CAREGIVER, "سارة أحمد", caregiver_phone, password)
        if CaregiverLink.query.filter_by(elder_user_id=elder.id, caregiver_user_id=caregiver.id).first() is None:
            db.session.add(CaregiverLink(elder_user_id=elder.id, caregiver_user_id=caregiver.id, linked_at=now))
        for minutes in range(0, 12 * 60, 10):
            step = minutes // 10
            db.session.add(
                VitalReading(
                    elder_user_id=elder.id,
                    recorded_at=now - timedelta(minutes=minutes),
                    heart_rate_bpm=72 + (step * 7) % 11,
                    spo2_percent=96 + step % 3,
                    body_temperature_c=36.5 + (step % 5) / 10,
                    source="demo",
                )
            )
        db.session.add(Alert(elder_user_id=elder.id, type=ALERT_FALL, source="demo", occurred_at=now - timedelta(hours=3)))
        db.session.commit()
        click.echo(f"Demo elder {elder.phone} and caregiver {caregiver.phone} ready (password: {password}).")


def _ensure_user(role: str, name: str, phone_raw: str, password: str) -> User:
    phone = normalize_phone(phone_raw)
    user = User.query.filter_by(phone=phone).first()
    if user is not None:
        return user
    user = User(role=role, full_name=name, phone=phone, password_hash=hash_password(password))
    db.session.add(user)
    db.session.flush()
    if role == ROLE_ELDER:
        db.session.add(ElderProfile(user_id=user.id, age_years=74, blood_type="O+", allergies="البنسلين", chronic_conditions="ضغط", medical_notes="بيانات تجريبية"))
    else:
        db.session.add(CaregiverProfile(user_id=user.id))
    return user
