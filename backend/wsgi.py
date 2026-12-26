"""WSGI entry point for production servers (waitress, gunicorn, etc.)."""

from evivor_api import create_app

app = create_app()
