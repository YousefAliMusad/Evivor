"""Create a consistent snapshot of the live SQLite database for deployment.

Usage:
    python scripts/snapshot_sqlite.py <destination.db>

Uses SQLite's online backup API to read the source safely while Flask is running.
The source database is opened read-only; only the destination file is written.
"""

from __future__ import annotations

import pathlib
import sqlite3
import sys


def main() -> int:
    if len(sys.argv) != 2:
        print("usage: python scripts/snapshot_sqlite.py <destination.db>", file=sys.stderr)
        return 2
    source = pathlib.Path(__file__).resolve().parents[1] / "instance" / "evivor-dev.db"
    destination = pathlib.Path(sys.argv[1]).expanduser().resolve()
    destination.parent.mkdir(parents=True, exist_ok=True)
    if source.resolve() == destination:
        print("refusing to overwrite the live database", file=sys.stderr)
        return 2

    src = sqlite3.connect(f"file:{source.as_posix()}?mode=ro", uri=True)
    dst = sqlite3.connect(str(destination))
    try:
        src.backup(dst)
        dst.commit()
        result = dst.execute("PRAGMA integrity_check").fetchone()[0]
    finally:
        src.close()
        dst.close()
    print(f"snapshot written: {destination} (integrity={result})")
    return 0 if result == "ok" else 1


if __name__ == "__main__":
    raise SystemExit(main())
