"""Minimal CORS support for browser previews and cross-origin health checks.

Native Android/iOS requests do not send an ``Origin`` header, so they are unaffected.
Configure allowed origins with the comma-separated ``CORS_ORIGINS`` environment variable
(``*`` allows any origin, which is safe here because authentication uses bearer tokens,
not cookies).
"""

from flask import Flask, request

_ALLOWED_METHODS = "GET, POST, DELETE, OPTIONS"
_ALLOWED_HEADERS = "Accept, Authorization, Content-Type"


def configure_cors(app: Flask) -> None:
    raw = str(app.config.get("CORS_ORIGINS", "*") or "*")
    origins = {item.strip().rstrip("/") for item in raw.split(",") if item.strip()}
    allow_any = "*" in origins

    @app.after_request
    def _add_cors_headers(response):
        origin = request.headers.get("Origin")
        if origin is None:
            return response
        normalized = origin.rstrip("/")
        if allow_any:
            response.headers["Access-Control-Allow-Origin"] = "*"
        elif normalized in origins:
            response.headers["Access-Control-Allow-Origin"] = origin
            response.headers.add("Vary", "Origin")
        else:
            return response

        if request.method == "OPTIONS":
            response.headers.setdefault("Access-Control-Allow-Methods", _ALLOWED_METHODS)
            response.headers.setdefault("Access-Control-Allow-Headers", _ALLOWED_HEADERS)
            response.headers.setdefault("Access-Control-Max-Age", "600")
        return response
