import sqlite3

from sqlalchemy import inspect
from sqlalchemy.engine import URL

from evivor_api import create_app
from evivor_api.extensions import db


def test_legacy_sqlite_device_owner_becomes_nullable_and_preserves_device(
    tmp_path, monkeypatch
):
    database = tmp_path / "legacy.sqlite3"
    original_hash = "a" * 64
    with sqlite3.connect(database) as connection:
        connection.executescript(
            """
            CREATE TABLE users (id VARCHAR(32) NOT NULL PRIMARY KEY);
            CREATE TABLE devices (
                id VARCHAR(32) NOT NULL,
                elder_user_id VARCHAR(32) NOT NULL,
                serial VARCHAR(64) NOT NULL,
                api_key_hash VARCHAR(64) NOT NULL,
                PRIMARY KEY (id),
                UNIQUE (elder_user_id),
                UNIQUE (serial),
                UNIQUE (api_key_hash),
                FOREIGN KEY(elder_user_id) REFERENCES users (id) ON DELETE CASCADE
            );
            """
        )
        connection.execute("INSERT INTO users (id) VALUES (?)", ("old-elder",))
        connection.execute(
            "INSERT INTO devices (id, elder_user_id, serial, api_key_hash) "
            "VALUES (?, ?, ?, ?)",
            ("device-id", "old-elder", "EVV-DEMO-01", original_hash),
        )

    monkeypatch.setenv("EVIVOR_ENV", "development")
    monkeypatch.setenv("SECRET_KEY", "isolated-schema-migration-test")
    app = create_app(
        {
            "SQLALCHEMY_DATABASE_URI": URL.create("sqlite", database=str(database)),
            "AUTO_CREATE_TABLES": False,
            "TESTING": True,
        }
    )
    try:
        with app.app_context():
            owner = next(
                column
                for column in inspect(db.engine).get_columns("devices")
                if column["name"] == "elder_user_id"
            )
            owner_fk = next(
                foreign_key
                for foreign_key in inspect(db.engine).get_foreign_keys("devices")
                if foreign_key["constrained_columns"] == ["elder_user_id"]
            )
            assert owner["nullable"] is True
            assert (owner_fk.get("options") or {}).get("ondelete") == "SET NULL"

            with db.engine.begin() as connection:
                connection.exec_driver_sql("DELETE FROM users WHERE id='old-elder'")
            with db.engine.connect() as connection:
                device = connection.exec_driver_sql(
                    "SELECT id, elder_user_id, serial, api_key_hash "
                    "FROM devices WHERE serial='EVV-DEMO-01'"
                ).one()
                assert tuple(device) == ("device-id", None, "EVV-DEMO-01", original_hash)
                assert connection.exec_driver_sql("PRAGMA foreign_key_check").all() == []
            db.session.remove()
            db.engine.dispose()
    finally:
        with app.app_context():
            db.session.remove()
            db.engine.dispose()
