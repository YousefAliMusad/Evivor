"""Safe in-place schema upgrades for databases created before the current models."""

import re

from sqlalchemy import inspect, text

from .extensions import db

ADDITIVE_COLUMNS: dict[str, dict[str, str]] = {
    "alerts": {
        "location_lat": "FLOAT",
        "location_lon": "FLOAT",
        "location_accuracy_m": "FLOAT",
        "location_captured_at": "TIMESTAMP",
        "location_source": "VARCHAR(16)",
        "location_status": "VARCHAR(16)",
        "location_age_seconds": "INTEGER",
        "push_retry_pending": "BOOLEAN NOT NULL DEFAULT FALSE",
        "push_retry_token_ids": "TEXT",
    },
    "elder_profiles": {
        "location_lat": "FLOAT",
        "location_lon": "FLOAT",
        "location_accuracy_m": "FLOAT",
        "location_captured_at": "TIMESTAMP",
        "location_source": "VARCHAR(16)",
    },
}

# Indexes that ``db.create_all`` will not add to a table that already exists.
# ``(name, table, ddl)`` triples; the DDL is idempotent on both SQLite and PostgreSQL.
REQUIRED_INDEXES: tuple[tuple[str, str, str], ...] = (
    (
        "uq_baseline_profile_active_per_activity",
        "baseline_profiles",
        "CREATE UNIQUE INDEX IF NOT EXISTS uq_baseline_profile_active_per_activity "
        "ON baseline_profiles (elder_user_id, activity) WHERE status = 'active'",
    ),
)

# The unique index above can only be added when the existing rows satisfy it. This
# maps the safest possible check for each guarded index; user data is never deleted.
_DUPLICATE_CHECKS: dict[str, str] = {
    "uq_baseline_profile_active_per_activity": (
        "SELECT elder_user_id, activity FROM baseline_profiles "
        "WHERE status = 'active' GROUP BY elder_user_id, activity HAVING COUNT(*) > 1 LIMIT 1"
    ),
}


def apply_additive_migrations() -> None:
    _upgrade_device_owner()
    inspector = inspect(db.engine)
    existing_tables = set(inspector.get_table_names())
    for table, columns in ADDITIVE_COLUMNS.items():
        if table not in existing_tables:
            continue
        present = {column["name"] for column in inspector.get_columns(table)}
        for name, sql_type in columns.items():
            if name not in present:
                db.session.execute(text(f'ALTER TABLE "{table}" ADD COLUMN "{name}" {sql_type}'))
    _apply_required_indexes(existing_tables)
    db.session.commit()


def _upgrade_device_owner() -> None:
    inspector = inspect(db.engine)
    if "devices" not in inspector.get_table_names():
        return

    owner_column = next(
        column
        for column in inspector.get_columns("devices")
        if column["name"] == "elder_user_id"
    )
    owner_foreign_keys = [
        foreign_key
        for foreign_key in inspector.get_foreign_keys("devices")
        if foreign_key.get("constrained_columns") == ["elder_user_id"]
    ]
    if len(owner_foreign_keys) > 1:
        raise RuntimeError("The devices owner column has multiple foreign keys.")
    owner_foreign_key = owner_foreign_keys[0] if owner_foreign_keys else None
    valid_foreign_key = (
        owner_foreign_key is not None
        and owner_foreign_key.get("referred_table") == "users"
        and owner_foreign_key.get("referred_columns") == ["id"]
        and str(
            (owner_foreign_key.get("options") or {}).get("ondelete") or ""
        ).upper()
        == "SET NULL"
    )
    if owner_column["nullable"] and valid_foreign_key:
        return

    if db.engine.dialect.name == "sqlite":
        _rebuild_sqlite_devices()
    elif db.engine.dialect.name == "postgresql":
        _upgrade_postgresql_device_owner(owner_column, owner_foreign_key)
    else:
        raise RuntimeError(
            "The database cannot safely unassign wearable ownership with this migration."
        )

    upgraded = inspect(db.engine)
    owner_column = next(
        column
        for column in upgraded.get_columns("devices")
        if column["name"] == "elder_user_id"
    )
    foreign_key = next(
        foreign_key
        for foreign_key in upgraded.get_foreign_keys("devices")
        if foreign_key.get("constrained_columns") == ["elder_user_id"]
    )
    options = foreign_key.get("options") or {}
    if (
        not owner_column["nullable"]
        or foreign_key.get("referred_table") != "users"
        or foreign_key.get("referred_columns") != ["id"]
        or str(options.get("ondelete") or "").upper() != "SET NULL"
    ):
        raise RuntimeError("Wearable ownership migration did not produce the expected constraint.")


def _rebuild_sqlite_devices() -> None:
    """Rebuild only the device table to make account deletion leave devices unassigned."""
    with db.engine.connect() as connection:
        connection.exec_driver_sql("PRAGMA foreign_keys=OFF")
        connection.commit()
        try:
            with connection.begin():
                source_sql = connection.execute(
                    text(
                        "SELECT sql FROM sqlite_master "
                        "WHERE type='table' AND name='devices'"
                    )
                ).scalar_one_or_none()
                if not source_sql:
                    raise RuntimeError("The existing SQLite devices table has no schema.")

                temporary_sql, table_count = re.subn(
                    r'(?is)^\s*CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?'
                    r'(?:"devices"|`devices`|\[devices\]|devices)(?=\s|\()',
                    "CREATE TABLE devices_unassigned_tmp",
                    source_sql,
                    count=1,
                )
                temporary_sql, owner_count = re.subn(
                    r"(?im)^(\s*elder_user_id\s+[^,\n]+?)\s+NOT\s+NULL\b",
                    r"\1",
                    temporary_sql,
                    count=1,
                )
                temporary_sql, foreign_key_count = re.subn(
                    r"(?i)(FOREIGN\s+KEY\s*\(\s*elder_user_id\s*\)\s*"
                    r"REFERENCES\s*users\s*\(\s*id\s*\))\s+ON\s+DELETE\s+CASCADE\b",
                    r"\1 ON DELETE SET NULL",
                    temporary_sql,
                    count=1,
                )
                if (table_count, owner_count, foreign_key_count) != (1, 1, 1):
                    raise RuntimeError(
                        "Unable to safely change the existing SQLite device-owner constraint."
                    )

                columns = [
                    column["name"]
                    for column in inspect(connection).get_columns("devices")
                ]
                if not columns:
                    raise RuntimeError("The existing SQLite devices table has no columns.")
                quoted_columns = ", ".join(f'"{column}"' for column in columns)
                objects = connection.execute(
                    text(
                        "SELECT sql FROM sqlite_master "
                        "WHERE tbl_name='devices' AND type IN ('index', 'trigger') "
                        "AND sql IS NOT NULL"
                    )
                ).scalars().all()
                original_count = connection.exec_driver_sql(
                    "SELECT COUNT(*) FROM devices"
                ).scalar_one()

                connection.exec_driver_sql(temporary_sql)
                connection.exec_driver_sql(
                    f"INSERT INTO devices_unassigned_tmp ({quoted_columns}) "
                    f"SELECT {quoted_columns} FROM devices"
                )
                copied_count = connection.exec_driver_sql(
                    "SELECT COUNT(*) FROM devices_unassigned_tmp"
                ).scalar_one()
                if copied_count != original_count:
                    raise RuntimeError("SQLite device table copy did not preserve all rows.")
                connection.exec_driver_sql("DROP TABLE devices")
                connection.exec_driver_sql(
                    "ALTER TABLE devices_unassigned_tmp RENAME TO devices"
                )
                for statement in objects:
                    connection.exec_driver_sql(statement)
        finally:
            connection.exec_driver_sql("PRAGMA foreign_keys=ON")
            connection.commit()

        violations = connection.exec_driver_sql("PRAGMA foreign_key_check").all()
        if violations:
            raise RuntimeError("SQLite foreign-key validation failed after device migration.")


def _upgrade_postgresql_device_owner(owner_column, owner_foreign_key) -> None:
    with db.engine.begin() as connection:
        if owner_foreign_key is not None:
            name = owner_foreign_key.get("name")
            if not name:
                raise RuntimeError("The existing PostgreSQL device-owner constraint is unnamed.")
            escaped_name = name.replace('"', '""')
            connection.exec_driver_sql(
                f'ALTER TABLE devices DROP CONSTRAINT "{escaped_name}"'
            )
        if not owner_column["nullable"]:
            connection.exec_driver_sql(
                "ALTER TABLE devices ALTER COLUMN elder_user_id DROP NOT NULL"
            )
        connection.exec_driver_sql(
            "ALTER TABLE devices ADD CONSTRAINT fk_devices_elder_user_id_users "
            "FOREIGN KEY (elder_user_id) REFERENCES users (id) ON DELETE SET NULL"
        )


def _apply_required_indexes(existing_tables: set[str]) -> None:
    """Create indexes the models expect but ``create_all`` cannot add to old tables.

    A guarded unique index is skipped when pre-existing rows would violate it, so an
    installation is never broken or have data removed during startup.
    """
    for name, table, ddl in REQUIRED_INDEXES:
        if table not in existing_tables:
            continue
        guard = _DUPLICATE_CHECKS.get(name)
        if guard is not None and db.session.execute(text(guard)).first() is not None:
            continue
        db.session.execute(text(ddl))

