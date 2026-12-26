# Production deployment (EVIVor backend)

The Flask API is production-ready through `wsgi.py` / `serve.py` (Waitress WSGI server).
All existing routes, authentication, device ingestion and data are unchanged.

## Required environment variables

| Variable | Value | Notes |
|---|---|---|
| `EVIVOR_ENV` | `production` | Requires `SECRET_KEY`; disables automatic table creation |
| `SECRET_KEY` | long random value | Generate per deployment; never commit |
| `DATABASE_URL` | `sqlite:////var/data/evivor.db` | Must point inside a persistent mounted disk |
| `PORT` | provided by host | `serve.py` binds `0.0.0.0:$PORT` |
| `PROXY_FIX_HOPS` | `1` | Behind one hosting reverse proxy (correct client IP / scheme) |
| `CORS_ORIGINS` | comma-separated origins or `*` | Browser previews only; native Android sends no Origin |
| `EXPO_ACCESS_TOKEN` | optional | Only if Expo push security is enabled |

## Provider files included

- `render.yaml` — Render Blueprint: Python web service, `/health` check, Waitress start command,
  1 GB persistent disk mounted at `/var/data`, generated `SECRET_KEY`, SQLite URL on the disk.
- `Procfile` — generic process definition (`web: python serve.py`).
- `Dockerfile` — Python 3.13 image with `/data` volume and Waitress on `$PORT`.

## Preserve existing users/devices/alerts

Before first deployment, create a consistent snapshot of the existing SQLite database:

```powershell
D:\EVIVor\backend\.venv\Scripts\python.exe D:\EVIVor\backend\scripts\snapshot_sqlite.py D:\EVIVor\backend\deploy\evivor.db
```

Place that snapshot at the persistent-disk path expected by `DATABASE_URL` (`/var/data/evivor.db`)
before starting the service for the first time. For Docker/Render-like hosts this means copying
the file to the mounted volume. Do not deploy an empty directory: with `EVIVOR_ENV=production`
tables are not auto-created, so the existing data file must be present.

## Local production smoke check

```powershell
$env:EVIVOR_ENV='production'
$env:SECRET_KEY=(python -c "import secrets; print(secrets.token_urlsafe(48))")
$env:DATABASE_URL='sqlite:///C:/path/to/snapshot.db'
$env:PORT='5055'
D:\EVIVor\backend\.venv\Scripts\python.exe D:\EVIVor\backend\serve.py
```

Health check: `GET http://127.0.0.1:5055/health` → `{"data":{"database":"ok","status":"ok",...}}`.
