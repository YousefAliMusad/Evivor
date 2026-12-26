"""Production WSGI launcher using Waitress (Windows/Linux compatible).

Reads the hosting provider's ``PORT`` variable and serves the existing Flask app.
Persistent SQLite storage is selected through ``DATABASE_URL``; for example on a
mounted disk: ``DATABASE_URL=sqlite:////var/data/evivor.db``.
"""

import os

from waitress import serve

from wsgi import app


def main() -> None:
    port = int(os.environ.get("PORT", "5000"))
    threads = int(os.environ.get("WAITRESS_THREADS", "4"))
    serve(app, host="0.0.0.0", port=port, threads=threads)


if __name__ == "__main__":
    main()
