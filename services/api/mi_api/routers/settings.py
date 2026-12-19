"""Laufzeit-Einstellungen und API-Schlüssel (Kap. 17/18).

* GET  /settings                 – alle nicht geheimen Einstellungen (wirksame Werte inkl. Standard)
* GET  /settings/{key}           – einzelner Schlüssel
* PUT  /settings/{key}           – Teilaktualisierung, streng validiert, auditiert
* POST /settings/{key}/reset     – auf Standard zurücksetzen
* GET  /settings/secrets         – nur Status (gesetzt?, Herkunft, letzte 4 Zeichen) – nie der Wert
* PUT  /settings/secrets/{name}  – Schlüssel setzen/löschen (Fernet-verschlüsselt in der DB)
"""
from __future__ import annotations

import copy
from typing import Any, Literal

from fastapi import APIRouter, Body, Depends, Request
from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator, model_validator
from sqlalchemy.orm import Session

from mi import settings_store
from mi.models import User
from mi.platform import defaults as _defaults  # noqa: F401  (registriert "legal")
from mi.platform.audit import audit

from ..deps import client_ip, current_user, get_db, require_admin
from ..errors import ApiError

router = APIRouter(prefix="/settings", tags=["Einstellungen"], dependencies=[Depends(current_user)])

# Werden über eigene Fach-Endpunkte geändert (Versionierung), hier nur lesbar.
READ_ONLY_KEYS = {"score_weights"}
EFFORT = Literal["low", "medium", "high", "xhigh", "max"]


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class LlmSettings(_Strict):
    enabled: bool | None = None
    model: str | None = Field(default=None, pattern=r"^claude-[a-z0-9-]+$", max_length=64)
    effort_analysis: EFFORT | None = None
    effort_assistant: EFFORT | None = None
    daily_budget_usd: float | None = Field(default=None, ge=0, le=10_000)
    classify_news: bool | None = None
    narratives: bool | None = None


class BudgetCategories(_Strict):
    daten: float | None = Field(default=None, ge=0, le=1_000_000)
    ki: float | None = Field(default=None, ge=0, le=1_000_000)
    hosting: float | None = Field(default=None, ge=0, le=1_000_000)
    speicher: float | None = Field(default=None, ge=0, le=1_000_000)


class FixedCosts(_Strict):
    hosting_usd: float | None = Field(default=None, ge=0, le=1_000_000)
    speicher_usd: float | None = Field(default=None, ge=0, le=1_000_000)


class BudgetSettings(_Strict):
    monthly_soft_usd: float | None = Field(default=None, ge=0, le=1_000_000)
    monthly_hard_usd: float | None = Field(default=None, ge=0, le=1_000_000)
    categories: BudgetCategories | None = None
    fixed_costs: FixedCosts | None = None


class RankingSettings(_Strict):
    min_coverage: float | None = Field(default=None, ge=0, le=1)
    max_entries: int | None = Field(default=None, ge=1, le=50)
    min_avg_volume_eur: float | None = Field(default=None, ge=0)
    max_data_age_hours: float | None = Field(default=None, gt=0, le=24 * 30)
    lock_on_critical_staleness: bool | None = None


class IdeasSettings(_Strict):
    top_n: int | None = Field(default=None, ge=1, le=50)
    per_category: int | None = Field(default=None, ge=1, le=50)
    min_coverage: float | None = Field(default=None, ge=0, le=1)
    default_risk_fraction: float | None = Field(default=None, gt=0, le=0.1)


class ValuationSettings(_Strict):
    risk_free_rate: float | None = Field(default=None, ge=-0.05, le=0.3)
    equity_risk_premium: float | None = Field(default=None, ge=0, le=0.3)
    terminal_growth: float | None = Field(default=None, ge=-0.05, le=0.1)


class AlertSettings(_Strict):
    price_move_pct: float | None = Field(default=None, gt=0, le=100)
    volume_ratio: float | None = Field(default=None, gt=0, le=1000)
    vix_level: float | None = Field(default=None, gt=0, le=200)
    dedup_hours: float | None = Field(default=None, ge=0, le=24 * 14)
    watchlist_only: bool | None = None
    min_severity_push: str | None = Field(default=None, max_length=32)
    min_severity_email: str | None = Field(default=None, max_length=32)


class UniverseSettings(_Strict):
    include: list[str] | None = Field(default=None, max_length=50)
    custom: list[str] | None = Field(default=None, max_length=2000)

    @field_validator("include", "custom")
    @classmethod
    def _clean(cls, v: list[str] | None) -> list[str] | None:
        return None if v is None else list(dict.fromkeys(s.strip()[:64] for s in v if s and s.strip()))


class RssFeed(_Strict):
    name: str = Field(min_length=1, max_length=120)
    url: str = Field(min_length=8, max_length=500)
    lang: str = Field(default="de", pattern=r"^[a-z]{2}$")

    @field_validator("url")
    @classmethod
    def _https(cls, v: str) -> str:
        if not v.startswith("https://"):
            raise ValueError("Nur https-Feeds sind erlaubt")
        return v


class LegalSettings(_Strict):
    operator_name: str | None = Field(default=None, max_length=200)
    address: str | None = Field(default=None, max_length=500)
    email: str | None = Field(default=None, max_length=200)
    phone: str | None = Field(default=None, max_length=60)
    responsible: str | None = Field(default=None, max_length=200)
    note: str | None = Field(default=None, max_length=2000)


class IntervalSettings(BaseModel):
    model_config = ConfigDict(extra="allow")

    @model_validator(mode="before")
    @classmethod
    def _check(cls, data: Any) -> Any:
        if not isinstance(data, dict):
            raise ValueError("Objekt erwartet")
        known = set((settings_store.DEFAULTS.get("intervals") or {}).keys())
        for k, v in data.items():
            if k not in known:
                raise ValueError(f"Unbekanntes Intervall: {k}")
            if isinstance(v, bool) or not isinstance(v, int) or not (5 <= v <= 7 * 24 * 3600):
                raise ValueError(f"Intervall {k}: ganze Sekunden zwischen 5 und 604800")
        return data


class ProviderSettings(BaseModel):
    model_config = ConfigDict(extra="allow")

    @model_validator(mode="before")
    @classmethod
    def _check(cls, data: Any) -> Any:
        if not isinstance(data, dict):
            raise ValueError("Objekt erwartet")
        known = set((settings_store.DEFAULTS.get("providers") or {}).keys())
        for k, v in data.items():
            if k not in known:
                raise ValueError(f"Unbekannter Anbieter: {k}")
            if not isinstance(v, bool):
                raise ValueError(f"Anbieter {k}: true/false erwartet")
        return data


def _http_url(v: str) -> str:
    v = v.strip()
    if not (v.startswith("https://") or v.startswith("http://")):
        raise ValueError("Nur http- oder https-Adressen sind erlaubt")
    if any(ch.isspace() for ch in v):
        raise ValueError("Adresse darf keine Leerzeichen enthalten")
    return v


class YoutubeChannel(_Strict):
    channel_id: str = Field(min_length=3, max_length=64, pattern=r"^[A-Za-z0-9_-]+$")
    name: str = Field(default="", max_length=200)
    note: str = Field(default="", max_length=500)


class PodcastFeed(_Strict):
    name: str = Field(min_length=1, max_length=200)
    url: str = Field(min_length=8, max_length=500)
    lang: str = Field(default="de", pattern=r"^[a-z]{2}$")

    _url = field_validator("url")(classmethod(lambda cls, v: _http_url(v)))


class SocialSources(BaseModel):
    """Zusätzliche Quellen (CONTRACTS §10) – nur offizielle APIs/RSS, Inhalte gelten als Meinung."""
    model_config = ConfigDict(extra="allow")
    enabled: bool | None = None
    youtube_channels: list[YoutubeChannel] | None = Field(default=None, max_length=200)
    youtube_queries: list[str] | None = Field(default=None, max_length=100)
    podcast_feeds: list[PodcastFeed] | None = Field(default=None, max_length=200)
    reddit_subreddits: list[str] | None = Field(default=None, max_length=100)
    reddit_enabled: bool | None = None

    @field_validator("youtube_queries")
    @classmethod
    def _queries(cls, v: list[str] | None) -> list[str] | None:
        if v is None:
            return v
        out = [q.strip()[:120] for q in v if q and q.strip()]
        return list(dict.fromkeys(out))

    @field_validator("reddit_subreddits")
    @classmethod
    def _subs(cls, v: list[str] | None) -> list[str] | None:
        if v is None:
            return v
        out = []
        for name in v:
            n = name.strip().removeprefix("r/").removeprefix("/r/")
            if not n:
                continue
            if not all(ch.isalnum() or ch == "_" for ch in n) or len(n) > 50:
                raise ValueError(f"Ungültiger Subreddit-Name: {name}")
            out.append(n)
        return list(dict.fromkeys(out))

    @model_validator(mode="after")
    def _extras(self) -> "SocialSources":
        for k, v in (self.model_extra or {}).items():
            if isinstance(v, str) and len(v) > 2000:
                raise ValueError(f"{k}: Text zu lang")
        return self


class CredibilitySettings(BaseModel):
    """Seriositätseinordnung (CONTRACTS §10). Overrides: Quellenschlüssel -> Score 0..100
    (oder {"score": 0..100, "note": "..."})."""
    model_config = ConfigDict(extra="allow")
    overrides: dict[str, Any] | None = None
    min_score_for_signals: float | None = Field(default=None, ge=0, le=100)
    min_score_for_feed: float | None = Field(default=None, ge=0, le=100)

    @field_validator("overrides")
    @classmethod
    def _overrides(cls, v: dict[str, Any] | None) -> dict[str, Any] | None:
        if v is None:
            return v
        if len(v) > 1000:
            raise ValueError("Zu viele Übersteuerungen")
        out: dict[str, Any] = {}
        for key, val in v.items():
            k = str(key).strip()[:200]
            if not k:
                continue
            score = val.get("score") if isinstance(val, dict) else val
            if isinstance(score, bool) or not isinstance(score, (int, float)) or not (0 <= score <= 100):
                raise ValueError(f"Übersteuerung {k}: Score 0–100 erwartet")
            if isinstance(val, dict):
                note = str(val.get("note") or "")[:500]
                out[k] = {"score": float(score), "note": note}
            else:
                out[k] = float(score)
        return out


SCHEMAS: dict[str, type[BaseModel]] = {
    "llm": LlmSettings, "budget": BudgetSettings, "ranking": RankingSettings, "ideas": IdeasSettings,
    "valuation": ValuationSettings, "alerts": AlertSettings, "universe": UniverseSettings,
    "legal": LegalSettings, "intervals": IntervalSettings, "providers": ProviderSettings,
    "social_sources": SocialSources, "credibility": CredibilitySettings,
}
# Ersetzt statt zusammengeführt (vollständige Objekte je Eintrag)
REPLACE_SUBKEYS = {"credibility": {"overrides"}}


def _deep_update(base: Any, upd: Any) -> Any:
    if isinstance(base, dict) and isinstance(upd, dict):
        out = copy.deepcopy(base)
        for k, v in upd.items():
            out[k] = _deep_update(base.get(k), v) if k in base else copy.deepcopy(v)
        return out
    return copy.deepcopy(upd)


def _types_compatible(default: Any, value: Any, path: str) -> None:
    """Generische Prüfung für Einstellungen anderer Bereiche: Struktur muss zum Standard passen."""
    if default is None:
        return
    if isinstance(default, bool):
        if not isinstance(value, bool):
            raise ValueError(f"{path}: true/false erwartet")
    elif isinstance(default, (int, float)):
        if isinstance(value, bool) or not isinstance(value, (int, float)):
            raise ValueError(f"{path}: Zahl erwartet")
    elif isinstance(default, str):
        if not isinstance(value, str) or len(value) > 5000:
            raise ValueError(f"{path}: Text erwartet")
    elif isinstance(default, list):
        if not isinstance(value, list) or len(value) > 5000:
            raise ValueError(f"{path}: Liste erwartet")
    elif isinstance(default, dict):
        if not isinstance(value, dict):
            raise ValueError(f"{path}: Objekt erwartet")
        if default:  # leere Standard-Dicts erlauben freie Schlüssel
            for k, v in value.items():
                if k not in default:
                    raise ValueError(f"{path}.{k}: unbekannter Schlüssel")
                _types_compatible(default[k], v, f"{path}.{k}")


def _validate(key: str, value: Any) -> Any:
    if key == "rss_feeds":
        if not isinstance(value, list) or len(value) > 100:
            raise ApiError(422, "validierung", "Liste von Feeds erwartet")
        try:
            return [RssFeed.model_validate(v).model_dump() for v in value]
        except ValidationError as exc:
            raise ApiError(422, "validierung", "Feed ungültig", _errors(exc)) from exc
    schema = SCHEMAS.get(key)
    if schema is not None:
        try:
            model = schema.model_validate(value)
        except ValidationError as exc:
            raise ApiError(422, "validierung", "Einstellung ungültig", _errors(exc)) from exc
        return model.model_dump(exclude_unset=True, exclude_none=True)
    try:
        _types_compatible(settings_store.DEFAULTS.get(key), value, key)
    except ValueError as exc:
        raise ApiError(422, "validierung", str(exc)) from exc
    return value


def _errors(exc: ValidationError) -> list[dict]:
    return [{"loc": list(e.get("loc", [])), "msg": e.get("msg")} for e in exc.errors()]


def _visible_keys() -> list[str]:
    keys = {k for k in settings_store.DEFAULTS if not k.startswith("secret:")} | set(SCHEMAS)
    return sorted(keys)


def _check_key(key: str) -> None:
    if key.startswith("secret:") or (key not in settings_store.DEFAULTS and key not in SCHEMAS):
        raise ApiError(404, "nicht_gefunden", f"Einstellung {key!r} unbekannt")


# --------------------------------------------------------------------------- Geheimnisse (vor /{key}!)
class SecretBody(BaseModel):
    value: str | None = Field(default=None, max_length=4096)


@router.get("/secrets")
def secrets_status():
    status = settings_store.secret_status()
    return {"items": [{"name": n, **v} for n, v in status.items()]}


@router.put("/secrets/{name}")
def set_secret(name: str, body: SecretBody, request: Request, user: User = Depends(require_admin),
               db: Session = Depends(get_db)):
    if name not in settings_store.SECRET_NAMES:
        raise ApiError(404, "nicht_gefunden", "Unbekannter Schlüsselname")
    value = (body.value or "").strip() or None
    if value is not None and any(ch in value for ch in "\r\n\t"):
        raise ApiError(422, "validierung", "Schlüssel darf keine Zeilenumbrüche enthalten")
    settings_store.set_secret(name, value)
    settings_store.clear_cache()
    audit(db, "key.set" if value else "key.clear", user_id=user.id, target=name, ip=client_ip(request))
    db.commit()
    st = settings_store.secret_status()[name]
    return {"name": name, **st}


# --------------------------------------------------------------------------- Einstellungen
@router.get("")
def all_settings():
    return {"items": {k: settings_store.get(k) for k in _visible_keys()},
            "read_only": sorted(READ_ONLY_KEYS)}


@router.get("/{key}")
def get_setting(key: str):
    _check_key(key)
    return {"key": key, "value": settings_store.get(key), "default": settings_store.DEFAULTS.get(key),
            "read_only": key in READ_ONLY_KEYS}


@router.put("/{key}")
def put_setting(key: str, request: Request, body: Any = Body(...), user: User = Depends(require_admin),
                db: Session = Depends(get_db)):
    _check_key(key)
    if key in READ_ONLY_KEYS:
        raise ApiError(409, "nur_lesbar", "Diese Einstellung wird über ihren Fachbereich versioniert geändert")
    if isinstance(body, dict) and set(body) == {"value"}:
        body = body["value"]
    clean = _validate(key, body)
    current = settings_store.get(key)
    if isinstance(current, dict) and isinstance(clean, dict):
        base = {k: v for k, v in current.items() if k not in (REPLACE_SUBKEYS.get(key, set()) & set(clean))}
        new = _deep_update(base, clean)
    else:
        new = clean
    if key == "budget":
        soft, hard = float(new.get("monthly_soft_usd", 0)), float(new.get("monthly_hard_usd", 0))
        if soft > hard:
            raise ApiError(422, "validierung", "Weiche Grenze darf die harte Grenze nicht übersteigen")
    settings_store.put(key, new)
    settings_store.clear_cache()
    changed = sorted(clean.keys()) if isinstance(clean, dict) else ["*"]
    audit(db, "settings.change", user_id=user.id, target=key, ip=client_ip(request), fields=changed)
    db.commit()
    return {"key": key, "value": settings_store.get(key)}


@router.post("/{key}/reset")
def reset_setting(key: str, request: Request, user: User = Depends(require_admin), db: Session = Depends(get_db)):
    _check_key(key)
    if key in READ_ONLY_KEYS:
        raise ApiError(409, "nur_lesbar", "Diese Einstellung wird über ihren Fachbereich versioniert geändert")
    settings_store.put(key, None)
    settings_store.clear_cache()
    audit(db, "settings.reset", user_id=user.id, target=key, ip=client_ip(request))
    db.commit()
    return {"key": key, "value": settings_store.get(key)}
