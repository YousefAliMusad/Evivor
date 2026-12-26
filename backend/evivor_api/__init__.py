from flask import Flask
from sqlalchemy import text
from werkzeug.middleware.proxy_fix import ProxyFix

from .config import load_config
from .cors import configure_cors
from .errors import register_error_handlers
from .extensions import db
from .responses import ok
from .timeutil import iso, utcnow


def create_app(overrides: dict | None = None) -> Flask:
    app = Flask(__name__, static_folder=None)
    app.config.update(load_config())
    if overrides:
        app.config.update(overrides)
    app.json.ensure_ascii = False

    proxy_hops = int(app.config.get("PROXY_FIX_HOPS", 0) or 0)
    if proxy_hops > 0:
        app.wsgi_app = ProxyFix(
            app.wsgi_app, x_for=proxy_hops, x_proto=proxy_hops, x_host=proxy_hops
        )
    configure_cors(app)
    db.init_app(app)

    from . import models  # noqa: F401  (register tables)
    from .cli import register_cli
    from .routes import auth, baseline, care, device, pairing
    from .schema import apply_additive_migrations

    for blueprint in (auth.bp, pairing.bp, care.bp, baseline.bp, device.bp):
        app.register_blueprint(blueprint)
    register_error_handlers(app)
    register_cli(app)

    @app.get("/health")
    def health():
        db.session.execute(text("SELECT 1"))
        return ok({"status": "ok", "database": "ok", "server_time": iso(utcnow())})

    with app.app_context():
        if app.config.get("AUTO_CREATE_TABLES", app.config["EVIVOR_ENV"] != "production"):
            db.create_all()
        # Existing installations keep their data; new nullable columns are added in place.
        apply_additive_migrations()

    return app
