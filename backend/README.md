# EVIVor backend (Flask API)

REST API for the EVIVor Android app: accounts, QR pairing, the elder–caregiver care team, vitals, alerts, device ingestion and Expo push fan-out.

## Setup (Windows, Git Bash)

```bash
cd backend
python -m venv .venv
./.venv/Scripts/python.exe -m pip install -r requirements-dev.txt
export SECRET_KEY="$(python -c 'import secrets; print(secrets.token_urlsafe(48))')"
./.venv/Scripts/python.exe -m flask --app evivor_api run --host 0.0.0.0 --port 5000
```

The Android emulator reaches the host at `http://10.0.2.2:5000` (the mobile app default). For a physical phone, set `EXPO_PUBLIC_API_URL` in the mobile app to the computer's LAN address or an HTTPS URL.

## Tests

```bash
./.venv/Scripts/python.exe -m pytest
```

Tests use in-memory SQLite plus one file-based SQLite database for the concurrent-redeem test. They never call the real Expo push service.

## Environment variables

| Variable | Default | Notes |
|---|---|---|
| `SECRET_KEY` | ephemeral (dev only) | **Required** when `EVIVOR_ENV=production`. Signs access tokens and keys pairing-code HMACs. |
| `EVIVOR_ENV` | `development` | `production` disables automatic `create_all`. |
| `DATABASE_URL` | `sqlite:///evivor-dev.db` | PostgreSQL: `postgresql://user:pass@host/db` (rewritten to the psycopg 3 driver). |
| `ACCESS_TOKEN_TTL_SECONDS` | 900 | |
| `REFRESH_TOKEN_TTL_SECONDS` | 2592000 | Refresh tokens rotate on every use; replaying an old one revokes the session. |
| `PAIRING_INVITATION_TTL_SECONDS` | 600 | Enforced server-side. |
| `PAIRING_MAX_FAILED_ATTEMPTS` / `PAIRING_ATTEMPT_WINDOW_SECONDS` | 5 / 600 | Per caregiver and per IP. |
| `LOGIN_MAX_FAILED_ATTEMPTS` / `LOGIN_ATTEMPT_WINDOW_SECONDS` | 8 / 900 | Per phone and per IP. |
| `DEVICE_OFFLINE_AFTER_SECONDS` | 300 | Heartbeat timeout before `DEVICE_OFFLINE`. |
| `EXPO_ACCESS_TOKEN` | none | Only if "enhanced push security" is enabled on the Expo account. |

No secrets are stored in this repository.

## CLI

```bash
F="./.venv/Scripts/python.exe -m flask --app evivor_api"
$F init-db                                    # create tables (no migrations yet)
$F seed-demo                                  # local demo accounts + readings marked source=demo
$F create-device --elder-phone 01000000001 --serial EVV-0001   # prints the device key once
$F monitor --interval 60                      # offline detection loop
$F check-offline                              # single offline-detection pass
$F prune-rate-limits
```

## API summary

All responses are `{"data": ...}` or `{"error": {"code", "message", "details?"}}`. Timestamps are ISO-8601 UTC (`Z`). Vital units appear in field names and in `units`.

| Method & path | Who | Purpose |
|---|---|---|
| `POST /api/v1/auth/register` | public | `role`, `full_name`, `phone`, `password` (+ caregiver `email`; elder `profile`) |
| `POST /api/v1/auth/login` | public | `phone`, `password` → user + tokens |
| `POST /api/v1/auth/refresh` | public | `refresh_token` → rotated tokens |
| `POST /api/v1/auth/logout` | any | revokes the session; optional `push_token` is disabled |
| `GET /api/v1/auth/me` | any | current account (+ elder profile) |
| `POST /api/v1/pairing/invitations` | elder | new invitation; cancels the previous one. Returns `qr_payload` and `manual_code` once |
| `GET /api/v1/pairing/invitations/current` | elder | latest invitation status (to see when it is used) |
| `DELETE /api/v1/pairing/invitations/current` | elder | cancel |
| `POST /api/v1/pairing/redeem` | caregiver | `{token}` (QR) or `{code}` (manual) → link created immediately |
| `GET /api/v1/caregivers/me/elders` | caregiver | linked elders |
| `GET /api/v1/elders/me/caregivers` | elder | care team |
| `DELETE /api/v1/elders/me/caregivers/<id>` | elder | remove; access ends on the next request |
| `POST /api/v1/elders/me/sos` | elder | help request → SOS alert + push |
| `GET /api/v1/overview?elder_id=` | linked caregiver / elder | profile, device, latest reading, care team |
| `GET /api/v1/alerts?elder_id=&status=all\|active\|acknowledged` | linked caregiver / elder | |
| `GET /api/v1/readings?elder_id=&hours=12` | linked caregiver / elder | |
| `POST /api/v1/alerts/<id>/acknowledge` | linked caregiver | records who/when; first acknowledger kept. **Acknowledged ≠ resolved.** |
| `POST`/`DELETE /api/v1/push-tokens` | any | register / unregister an Expo push token (Android) |
| `POST /api/v1/device/heartbeat` | device key | battery, firmware, batched readings |
| `POST /api/v1/device/events` | device key | `FALL` or `SOS`; `event_id` makes retries idempotent |
| `GET /health` | public | |

Caregiver requests are checked against an active link on every call. Unknown and unrelated elder IDs return the same `404`.

### Pairing security

- QR payload = a 256-bit random URL-safe token, nothing else. Manual code = 8 characters from `ABCDEFGHJKMNPQRSTUVWXYZ23456789`.
- The database stores only `sha256(token)` and `HMAC-SHA256(SECRET_KEY, code)`.
- At most one active invitation per elder, enforced by a partial unique index.
- Consumption is a conditional `UPDATE … WHERE status='active' AND expires_at > now`, so concurrent redeems cannot both succeed.
- Expired, cancelled and used invitations are rejected with distinct codes. Failed manual codes are rate-limited (`429`).

### Device API

The `EVIVor_Model_Integration_v1` firmware posts genuine vitals and FALL-candidate events to this API when `EVIVOR_BACKEND_HOST` and `EVIVOR_DEVICE_API_KEY` are configured for a trusted local LAN (plain HTTP only). The older `firmware/blink` firmware does not call this API. A device sends:

Registered wearables can be left unassigned between Elder accounts. Their authenticated heartbeats keep device status current, but readings are not attributed and alert events are rejected until secure pairing associates the registered serial and existing API key with an Elder.

```
POST /api/v1/device/heartbeat
Authorization: Device <key from create-device>
{"battery_percent": 80, "firmware_version": "0.2.0",
 "readings": [{"recorded_at": "2026-11-21T09:00:00Z", "heart_rate_bpm": 76, "spo2_percent": 97, "body_temperature_c": 36.6}]}

POST /api/v1/device/events
{"type": "FALL", "occurred_at": "2026-11-21T09:00:05Z", "event_id": "boot3-17"}
```

On-wrist safety behaviour must not depend on this API or on the internet.

## Push notifications

- Alerts are committed first, then pushed to every installation of every linked caregiver via the Expo Push Service (`channelId: alerts`, high priority).
- Lock-screen text names only the alert kind and the elder's first name; it never includes readings.
- `DeviceNotRegistered` tickets disable the token. Gateway errors are logged and never block alert creation.
- **Delivery is not guaranteed.** An accepted ticket means Expo accepted the message, not that the phone showed it. Push receipts are not polled yet.

### Credentials still required (manual)

1. An Expo account: run `eas init` in `mobile-app` so `extra.eas.projectId` exists (required by `getExpoPushTokenAsync`).
2. A Firebase project with an Android app whose package matches `android.package` in `app.json`. Download `google-services.json` and keep it out of git, or provide it as an EAS file secret.
3. Upload the FCM V1 service-account key: `eas credentials` → Android → Google Service Account Key for FCM V1.
4. A development or production build (`eas build -p android --profile development`). Remote push does not work in Expo Go on Android.
5. Optional: `EXPO_ACCESS_TOKEN` on the server if enhanced push security is enabled.

## Known limitations

- Tables are created with `create_all`; there are no Alembic migrations yet.
- The offline monitor is a CLI loop; production needs a scheduler or worker process.
- Android release builds block cleartext HTTP, so the API needs HTTPS outside development.
- Rate limiting uses the request's remote address; behind a proxy, configure `ProxyFix` first.
