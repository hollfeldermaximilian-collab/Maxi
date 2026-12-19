"""Strukturierte Fehler (Vertrag): {"error": {"code", "message", "details"}}."""
from __future__ import annotations

from typing import Any

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException


class ApiError(Exception):
    def __init__(self, status: int, code: str, message: str, details: Any = None):
        self.status, self.code, self.message, self.details = status, code, message, details


def not_found(what: str = "Ressource") -> ApiError:
    return ApiError(404, "nicht_gefunden", f"{what} nicht gefunden")


def body(code: str, message: str, details: Any = None) -> dict:
    return {"error": {"code": code, "message": message, "details": details}}


_STATUS_CODES = {400: "ungueltig", 401: "nicht_angemeldet", 403: "verboten", 404: "nicht_gefunden",
                 405: "methode_unzulaessig", 409: "konflikt", 422: "validierung", 429: "zu_viele_anfragen",
                 503: "nicht_verfuegbar"}


def install(app: FastAPI) -> None:
    @app.exception_handler(ApiError)
    async def _api_error(_: Request, exc: ApiError):
        return JSONResponse(body(exc.code, exc.message, exc.details), status_code=exc.status)

    @app.exception_handler(StarletteHTTPException)
    async def _http_error(_: Request, exc: StarletteHTTPException):
        detail = exc.detail
        if isinstance(detail, dict) and "code" in detail:
            return JSONResponse({"error": detail}, status_code=exc.status_code, headers=getattr(exc, "headers", None))
        code = _STATUS_CODES.get(exc.status_code, "fehler")
        return JSONResponse(body(code, str(detail)), status_code=exc.status_code, headers=getattr(exc, "headers", None))

    @app.exception_handler(RequestValidationError)
    async def _validation(_: Request, exc: RequestValidationError):
        details = [{"loc": list(e.get("loc", [])), "msg": e.get("msg"), "type": e.get("type")} for e in exc.errors()]
        return JSONResponse(body("validierung", "Eingaben ungültig", details), status_code=422)


__all__ = ["ApiError", "HTTPException", "install", "not_found", "body"]
