"""Eigenes Profil, persönliche Einstellungen, DSGVO-Export und -Löschung (Kap. 14/18)."""
from __future__ import annotations

import io
import json
import re
import zipfile
from datetime import date, datetime
from decimal import Decimal
from typing import Any, Literal

from fastapi import APIRouter, Depends, Request, Response
from mi.db import Base
from mi.models import AppSetting, AuditEvent, User, utcnow
from mi.platform import accounts
from mi.platform.audit import audit
from mi.platform.mail import MailError
from mi.platform.policy import is_privileged_role
from mi.platform.security import verify_password
from mi.util import iso
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from sqlalchemy import Table, delete, select, update
from sqlalchemy.orm import Session

from ..deps import client_ip, current_user, get_db, rate_limit
from ..errors import ApiError

router = APIRouter(prefix="/me", tags=["Profil"], dependencies=[Depends(current_user)])

HORIZONS = {"1d", "1w", "1m", "3m", "6m", "1y", "5y"}

# Spalten, die nie exportiert werden (Geheimnisse/Hashes)
SENSITIVE_COLUMNS = {"password_hash", "totp_secret", "totp_pending_secret", "csrf_token", "code_hash", "p256dh",
                     "auth", "secret", "token", "token_hash"}
# Tabellen, die nie exportiert/generisch gelöscht werden
EXCLUDED_TABLES = {"sessions", "recovery_codes", "user_security", "app_settings", "audit_events", "users",
                   "account_tokens"}


# --------------------------------------------------------------------------- Profil
class ProfileBody(BaseModel):
    email: str | None = Field(default=None, max_length=255)

    @field_validator("email")
    @classmethod
    def _email(cls, v: str | None) -> str | None:
        if v is None or not v.strip():
            return None
        v = v.strip().lower()
        if not accounts.email_valid(v):
            raise ValueError("Ungültige E-Mail-Adresse")
        return v


def _profile(user: User) -> dict:
    return {"id": user.id, "username": user.username, "email": user.email, "role": user.role,
            "email_verified": bool(user.email_verified_at) or is_privileged_role(user.role),
            "email_verified_at": iso(user.email_verified_at),
            "terms_version": user.terms_version, "privacy_version": user.privacy_version,
            "consented_at": iso(user.consented_at),
            "totp_enabled": bool(user.totp_enabled), "created_at": iso(user.created_at),
            "last_login_at": iso(user.last_login_at), "password_changed_at": iso(user.password_changed_at)}


@router.get("")
def me(user: User = Depends(current_user)):
    return _profile(user)


@router.put("", dependencies=[Depends(rate_limit("profile", 10, 600))])
def update_me(body: ProfileBody, request: Request, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """E-Mail ändern. Eigentümer/Admin: sofort. Registrierte Nutzer: neue Adresse wird erst nach
    Bestätigung per Link übernommen (Antwort verrät nicht, ob die Adresse schon vergeben ist)."""
    u = db.get(User, user.id)
    new = str(body.email) if body.email else None
    if new == u.email:
        return _profile(u)
    taken = new is not None and db.scalar(select(User.id).where(User.email == new, User.id != u.id)) is not None
    if is_privileged_role(u.role):
        if taken:
            raise ApiError(409, "email_vergeben", "Diese E-Mail-Adresse wird bereits verwendet")
        u.email = new
        audit(db, "profile.update", user_id=u.id, ip=client_ip(request), fields=["email"])
        db.commit()
        return _profile(u)
    if new is None:
        raise ApiError(422, "validierung", "Für ein Konto ist eine E-Mail-Adresse erforderlich")
    out = _profile(u)
    out["pending_email"] = True
    out["message"] = "Wir haben einen Bestätigungslink an die neue Adresse gesendet. Erst danach wird sie übernommen."
    if not taken:
        try:
            accounts.send_verification(db, u, email=new)
        except MailError:
            db.rollback()
            raise ApiError(503, "mail_fehler", "E-Mail konnte nicht gesendet werden – bitte später erneut versuchen") from None
    audit(db, "profile.email_change_requested", user_id=u.id, ip=client_ip(request))
    db.commit()
    return out


# --------------------------------------------------------------------------- Präferenzen
PREF_KEY_RE = re.compile(r"^[a-z][a-z0-9_]{0,40}$")
MAX_EXTRA_PREFS = 30
MAX_PREF_JSON = 20_000


def _check_extras(extra: dict | None, where: str) -> None:
    """Zusätzliche (von anderen Bereichen genutzte) Schlüssel: nur einfache Namen, begrenzte Größe."""
    if not extra:
        return
    if len(extra) > MAX_EXTRA_PREFS:
        raise ValueError(f"Zu viele zusätzliche Schlüssel in {where}")
    for key, value in extra.items():
        if not PREF_KEY_RE.match(key):
            raise ValueError(f"Ungültiger Schlüssel in {where}: {key[:50]}")
        if len(json.dumps(value, default=str)) > MAX_PREF_JSON:
            raise ValueError(f"Wert zu groß: {where}.{key}")


class DashboardPrefs(BaseModel):
    # Die Web-Shell speichert zusätzlich `shown` (eingeblendete Module, die standardmäßig aus sind).
    model_config = ConfigDict(extra="allow")
    order: list[str] = Field(default_factory=list, max_length=200)
    hidden: list[str] = Field(default_factory=list, max_length=200)
    shown: list[str] = Field(default_factory=list, max_length=200)
    sizes: dict[str, Literal["s", "m", "l", "xl"]] = Field(default_factory=dict)

    @model_validator(mode="after")
    def _extras(self):
        _check_extras(self.model_extra, "dashboard")
        return self


class SourcePrefs(BaseModel):
    """Quellenanzeige auf Wunsch (CONTRACTS §10): Quellen werden immer gespeichert, aber nur angezeigt,
    wenn der Nutzer das will."""
    model_config = ConfigDict(extra="forbid")
    show: bool = False
    min_credibility: int = Field(default=0, ge=0, le=100)


class PrefsBody(BaseModel):
    """Bekannte Schlüssel werden streng geprüft; weitere Schlüssel (andere Bereiche über `usePref`) sind
    erlaubt, sofern Name und Größe passen."""
    model_config = ConfigDict(extra="allow")
    dashboard: DashboardPrefs | None = None
    sources: SourcePrefs | None = None
    theme: Literal["dark", "light", "system"] | None = None
    risk_tolerance: Literal["niedrig", "mittel", "hoch"] | None = None
    horizons: list[str] | None = Field(default=None, max_length=7)
    preferred_sectors: list[str] | None = Field(default=None, max_length=50)
    strategies: list[str] | None = Field(default=None, max_length=50)
    notes: str | None = Field(default=None, max_length=20000)
    density: Literal["normal", "kompakt"] | None = None
    reduced_motion: bool | None = None
    sidebar_collapsed: bool | None = None

    @field_validator("horizons")
    @classmethod
    def _horizons(cls, v: list[str] | None) -> list[str] | None:
        if v is None:
            return v
        bad = [h for h in v if h not in HORIZONS]
        if bad:
            raise ValueError(f"Unbekannte Horizonte: {', '.join(bad)}")
        return list(dict.fromkeys(v))

    @model_validator(mode="after")
    def _extras(self):
        _check_extras(self.model_extra, "prefs")
        return self

    @field_validator("preferred_sectors", "strategies")
    @classmethod
    def _short_strings(cls, v: list[str] | None) -> list[str] | None:
        if v is None:
            return v
        out = [s.strip()[:80] for s in v if s and s.strip()]
        return list(dict.fromkeys(out))


PREF_DEFAULTS: dict[str, Any] = {
    "dashboard": {"order": [], "hidden": [], "shown": [], "sizes": {}},
    "sources": {"show": False, "min_credibility": 0},
    "theme": "dark",
    "risk_tolerance": None,
    "horizons": [],
    "preferred_sectors": [],
    "strategies": [],
    "notes": "",
    "density": "normal",
    "reduced_motion": False,
    "sidebar_collapsed": False,
}


def _prefs(user: User) -> dict:
    stored = {k: v for k, v in (user.prefs or {}).items() if not k.startswith("_")}
    return {**PREF_DEFAULTS, **stored}


@router.get("/prefs")
def get_prefs(user: User = Depends(current_user)):
    return _prefs(user)


@router.put("/prefs")
@router.patch("/prefs")
def put_prefs(body: PrefsBody, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Teilaktualisierung: nur übermittelte Felder werden geändert."""
    u = db.get(User, user.id)
    current = dict(u.prefs or {})
    changes = body.model_dump(exclude_unset=True)
    current.update(changes)
    u.prefs = current
    db.commit()
    return _prefs(u)


@router.post("/prefs/reset")
def reset_prefs(user: User = Depends(current_user), db: Session = Depends(get_db)):
    u = db.get(User, user.id)
    u.prefs = {}
    db.commit()
    return _prefs(u)


# --------------------------------------------------------------------------- Export / Löschung
def _jsonable(v: Any) -> Any:
    if isinstance(v, (datetime, date)):
        return iso(v)
    if isinstance(v, Decimal):
        return str(v)
    return v


def _owned_rows(db: Session, user_id: int) -> dict[str, list[dict]]:
    """Alle Zeilen, die dem Benutzer gehören – generisch über user_id/portfolio_id/watchlist_id/alert_id."""
    tables = Base.metadata.tables
    out: dict[str, list[dict]] = {}
    keys: dict[str, set] = {"user_id": {user_id}}

    def ids_of(table: str) -> set:
        t = tables.get(table)
        if t is None or "user_id" not in t.c:
            return set()
        return set(db.execute(select(t.c.id).where(t.c.user_id == user_id)).scalars())

    keys["portfolio_id"] = ids_of("portfolios")
    keys["watchlist_id"] = ids_of("watchlists")
    keys["alert_id"] = ids_of("alerts")
    for name, t in sorted(tables.items()):
        if name in EXCLUDED_TABLES:
            continue
        cond = None
        for col, vals in keys.items():
            if col in t.c and vals:
                cond = t.c[col].in_(vals) if cond is None else (cond | t.c[col].in_(vals))
        if cond is None:
            continue
        rows = db.execute(select(t).where(cond)).mappings().all()
        if rows:
            out[name] = [{k: _jsonable(v) for k, v in r.items() if k not in SENSITIVE_COLUMNS} for r in rows]
    return out


@router.get("/export")
def export(request: Request, format: Literal["zip", "json"] = "zip", user: User = Depends(current_user),
           db: Session = Depends(get_db), _rl=Depends(rate_limit("export", 5, 60))):
    """DSGVO-Export aller personenbezogenen Daten (ohne Passwort-/Schlüsselhashes und API-Schlüssel)."""
    u = db.get(User, user.id)
    data = _owned_rows(db, u.id)
    # Globale Einstellungen gehören dem Betreiber – nur in dessen Export
    settings_rows = {r.key: r.value for r in db.scalars(select(AppSetting))
                     if not r.key.startswith("secret:")} if is_privileged_role(u.role) else {}
    audit_rows = [{"ts": iso(a.ts), "action": a.action, "target": a.target, "ip": a.ip, "details": a.details}
                  for a in db.scalars(select(AuditEvent).where(AuditEvent.user_id == u.id).order_by(AuditEvent.ts))]
    meta = {"exported_at": iso(utcnow()), "format_version": 1,
            "hinweis": "Export ohne Passwort-Hash, TOTP-Geheimnis, Wiederherstellungscodes und API-Schlüssel."}
    bundle = {"meta": meta, "profile": _profile(u), "prefs": _prefs(u), "settings": settings_rows,
              "audit": audit_rows, "tables": data}
    audit(db, "data.export", user_id=u.id, ip=client_ip(request), format=format, tables=sorted(data))
    db.commit()
    stamp = utcnow().strftime("%Y%m%d-%H%M%S")
    if format == "json":
        payload = json.dumps(bundle, ensure_ascii=False, indent=2, default=str).encode()
        return Response(payload, media_type="application/json",
                        headers={"Content-Disposition": f'attachment; filename="mi-export-{stamp}.json"'})
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        for key in ("meta", "profile", "prefs", "settings", "audit"):
            zf.writestr(f"{key}.json", json.dumps(bundle[key], ensure_ascii=False, indent=2, default=str))
        for name, rows in data.items():
            zf.writestr(f"tabellen/{name}.json", json.dumps(rows, ensure_ascii=False, indent=2, default=str))
    return Response(buf.getvalue(), media_type="application/zip",
                    headers={"Content-Disposition": f'attachment; filename="mi-export-{stamp}.zip"'})


class DeleteBody(BaseModel):
    password: str = Field(min_length=1, max_length=1024)
    confirm: str
    scope: Literal["daten", "konto"] = "daten"


def delete_user_data(db: Session, user_id: int, delete_account: bool) -> dict[str, int]:
    """Löscht alle Daten eines Benutzers (Kinder vor Eltern). Audit-Einträge werden anonymisiert."""
    tables = Base.metadata.tables
    counts: dict[str, int] = {}

    def ids_of(table: str) -> set:
        t = tables.get(table)
        if t is None:
            return set()
        return set(db.execute(select(t.c.id).where(t.c.user_id == user_id)).scalars())

    keys = {"portfolio_id": ids_of("portfolios"), "watchlist_id": ids_of("watchlists"),
            "alert_id": ids_of("alerts"), "user_id": {user_id}}
    for t in reversed(Base.metadata.sorted_tables):
        if t.name in EXCLUDED_TABLES:
            continue
        cond = None
        for col, vals in keys.items():
            if col in t.c and vals:
                cond = t.c[col].in_(vals) if cond is None else (cond | t.c[col].in_(vals))
        if cond is None:
            continue
        res = db.execute(delete(t).where(cond))
        if res.rowcount:
            counts[t.name] = res.rowcount
    user = db.get(User, user_id)
    if user is not None:
        user.prefs = {}
    if delete_account:
        audits: Table = tables["audit_events"]
        db.execute(update(audits).where(audits.c.user_id == user_id).values(user_id=None))
        for name in ("sessions", "recovery_codes", "user_security", "account_tokens"):
            t = tables.get(name)
            if t is not None:
                db.execute(delete(t).where(t.c.user_id == user_id))
        db.execute(delete(tables["users"]).where(tables["users"].c.id == user_id))
    return counts


@router.post("/delete")
def delete_me(body: DeleteBody, request: Request, response: Response, user: User = Depends(current_user),
              db: Session = Depends(get_db), _rl=Depends(rate_limit("delete", 5, 60))):
    """Löschung nach DSGVO. scope="daten": persönliche Daten (Portfolios, Watchlists, Alarme, Journal,
    Präferenzen); scope="konto": zusätzlich das Konto selbst. Das Eigentümerkonto kann nicht
    selbst gelöscht werden (nur per CLI), damit die Seite nicht verwaist."""
    expected = "LÖSCHEN"
    if body.confirm.strip().upper() not in {expected, "LOESCHEN"}:
        raise ApiError(400, "bestaetigung_fehlt", f'Bitte zur Bestätigung "{expected}" eingeben')
    u = db.get(User, user.id)
    if body.scope == "konto" and u.role == "owner":
        raise ApiError(409, "eigentuemer", "Das Eigentümerkonto kann nicht über die Oberfläche gelöscht werden")
    if not verify_password(u.password_hash, body.password):
        audit(db, "data.delete_fail", user_id=u.id, ip=client_ip(request))
        db.commit()
        raise ApiError(400, "passwort_falsch", "Passwort ist falsch")
    counts = delete_user_data(db, u.id, delete_account=body.scope == "konto")
    audit(db, "data.delete", user_id=None if body.scope == "konto" else u.id, ip=client_ip(request),
          scope=body.scope, tables=counts)
    db.commit()
    if body.scope == "konto":
        from .auth import _clear_cookies

        _clear_cookies(response)
    return {"ok": True, "scope": body.scope, "deleted": counts}
