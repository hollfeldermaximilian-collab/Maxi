"""Anbieter-Registry mit Entitlements (Kap. 04).

Für jeden Anbieter ist dokumentiert, WAS er liefern darf (Abdeckung, Verzögerung,
Historie, Limits, Kosten, Nutzungsrechte). Es gibt **keine pauschale
Echtzeitannahme**: Die Verzögerung wird je Markt angegeben; ist sie unbekannt
(tarifabhängig), gilt konservativ 15 Minuten. Alle Angaben stammen aus der
öffentlichen Anbieterdokumentation (Kenntnisstand 2026) und MÜSSEN vom Betreiber
mit dem eigenen Tarif abgeglichen werden – sie sind in den Einstellungen
überschreibbar (`data.entitlement_overrides`).

Lizenzwerte: `licensed` (vertraglich, mit eigenem Schlüssel), `public` (öffentliche
Daten amtlicher/offener Quellen), `unofficial` (inoffiziell, keine Lizenz), `demo`.
"""
from __future__ import annotations

from dataclasses import asdict, dataclass, field
from typing import Any

from .. import settings_store

# Datenarten
QUOTES, BARS_DAILY, BARS_INTRADAY, FUNDAMENTALS, PROFILE, CORP_ACTIONS, NEWS, CALENDAR, MACRO, FILINGS, \
    INSIDER, HOLDINGS, FX_REF, SEARCH = ("quotes", "bars_daily", "bars_intraday", "fundamentals", "profile",
                                         "corporate_actions", "news", "calendar", "macro", "filings", "insider",
                                         "holdings", "fx_reference", "search")

CONSERVATIVE_DELAY = 15


@dataclass(frozen=True)
class ProviderInfo:
    name: str
    label: str
    key_secret: str | None  # None = kein Schlüssel nötig
    key_required: bool
    data_types: tuple[str, ...]
    asset_classes: tuple[str, ...]
    regions: tuple[str, ...]  # US, EU, DE, UK, ASIA, GLOBAL
    # Verzögerung in Minuten je Marktsegment ("US", "EU", "index", "fx", "crypto", "commodity", "default");
    # None = Tagesendwerte (kein Intraday-Kurs)
    delays: dict[str, int | None]
    history: str
    rate_limit: str
    per_minute: float
    daily_limit: int | None
    cost: str
    license: str
    usage_rights: str
    docs_url: str
    host: str
    tested: str  # live | fixture
    notes: str = ""
    extra: dict = field(default_factory=dict)


PROVIDERS: dict[str, ProviderInfo] = {p.name: p for p in [
    ProviderInfo(
        name="finnhub", label="Finnhub", key_secret="FINNHUB_API_KEY", key_required=True,
        data_types=(QUOTES, PROFILE, FUNDAMENTALS, NEWS, CALENDAR, INSIDER, SEARCH, BARS_DAILY),
        asset_classes=("stock", "etf"), regions=("US",),
        delays={"US": 0, "default": CONSERVATIVE_DELAY},
        history="Kerzen nur in Bezahltarifen; Kennzahlen mehrjährig",
        rate_limit="60 Aufrufe/Minute (Free)", per_minute=55, daily_limit=None,
        cost="Free-Tarif kostenlos; internationale Börsen/Kerzen kostenpflichtig",
        license="licensed", usage_rights="Persönliche, nicht-kommerzielle Nutzung lt. Finnhub-Bedingungen",
        docs_url="https://finnhub.io/docs/api", host="finnhub.io", tested="fixture",
        notes="Echtzeit-Kurse nur für US-Aktien lt. Doku; andere Märkte tarifabhängig.",
    ),
    ProviderInfo(
        name="alphavantage", label="Alpha Vantage", key_secret="ALPHAVANTAGE_API_KEY", key_required=True,
        data_types=(QUOTES, BARS_DAILY, FUNDAMENTALS, PROFILE),
        asset_classes=("stock", "etf", "fx"), regions=("US", "EU", "DE", "UK", "GLOBAL"),
        delays={"default": None},
        history="Tageskurse 20+ Jahre (full), Free nur 'compact' (100 Tage) je nach Endpunkt",
        rate_limit="25 Anfragen/Tag (Free)", per_minute=5, daily_limit=25,
        cost="Free stark limitiert; Premium kostenpflichtig",
        license="licensed", usage_rights="Lt. Alpha-Vantage-Bedingungen; Echtzeit/US-Intraday nur Premium",
        docs_url="https://www.alphavantage.co/documentation/", host="www.alphavantage.co", tested="fixture",
        notes="Im Free-Tarif nur Tagesendwerte (Status 'Schlusskurs'), keine Echtzeitannahme.",
    ),
    ProviderInfo(
        name="twelvedata", label="Twelve Data", key_secret="TWELVEDATA_API_KEY", key_required=True,
        data_types=(QUOTES, BARS_DAILY, BARS_INTRADAY, SEARCH),
        asset_classes=("stock", "etf", "index", "fx", "crypto", "commodity"),
        regions=("US", "EU", "DE", "UK", "ASIA", "GLOBAL"),
        delays={"US": CONSERVATIVE_DELAY, "EU": CONSERVATIVE_DELAY, "fx": 0, "crypto": 0,
                "default": CONSERVATIVE_DELAY},
        history="Intraday und Tageskurse, Tiefe tarifabhängig",
        rate_limit="8 Credits/Minute, 800/Tag (Basic)", per_minute=8, daily_limit=800,
        cost="Basic kostenlos (US + FX + Krypto); internationale Börsen kostenpflichtig",
        license="licensed", usage_rights="Lt. Twelve-Data-Bedingungen (private Nutzung)",
        docs_url="https://twelvedata.com/docs", host="api.twelvedata.com", tested="fixture",
        notes="Verzögerung je Börse und Tarif; konservativ 15 min angenommen.",
    ),
    ProviderInfo(
        name="fmp", label="Financial Modeling Prep", key_secret="FMP_API_KEY", key_required=True,
        data_types=(QUOTES, BARS_DAILY, FUNDAMENTALS, PROFILE, CALENDAR, CORP_ACTIONS, SEARCH),
        asset_classes=("stock", "etf", "index", "fx", "commodity", "crypto"),
        regions=("US", "EU", "DE", "UK", "GLOBAL"),
        delays={"default": CONSERVATIVE_DELAY},
        history="Tageskurse mehrjährig; Abschlüsse jährlich/quartalsweise (Free eingeschränkt)",
        rate_limit="250 Anfragen/Tag (Free)", per_minute=20, daily_limit=250,
        cost="Free eingeschränkt; Starter/Premium kostenpflichtig",
        license="licensed", usage_rights="Lt. FMP-Bedingungen (persönliche Nutzung)",
        docs_url="https://site.financialmodelingprep.com/developer/docs", host="financialmodelingprep.com",
        tested="fixture", notes="Abdeckung je Symbol im Free-Tarif begrenzt.",
    ),
    ProviderInfo(
        name="polygon", label="Massive (Polygon.io)", key_secret="POLYGON_API_KEY", key_required=True,
        data_types=(BARS_DAILY, QUOTES, PROFILE, CORP_ACTIONS),
        asset_classes=("stock", "etf", "fx", "crypto"), regions=("US",),
        delays={"US": None, "default": None},
        history="Free: Tagesaggregate ca. 2 Jahre, Vortagesschluss",
        rate_limit="5 Aufrufe/Minute (Free)", per_minute=5, daily_limit=None,
        cost="Free: nur Tagesendwerte; Echtzeit/verzögert kostenpflichtig",
        license="licensed", usage_rights="Lt. Massive/Polygon-Bedingungen (nicht-professionelle Nutzung)",
        docs_url="https://polygon.io/docs", host="api.polygon.io", tested="fixture",
        notes="Free-Tarif liefert nur Tagesendwerte (kein Intraday-Kurs).",
    ),
    ProviderInfo(
        name="coingecko", label="CoinGecko", key_secret="COINGECKO_API_KEY", key_required=False,
        data_types=(QUOTES, BARS_DAILY, PROFILE),
        asset_classes=("crypto",), regions=("GLOBAL",),
        delays={"crypto": 1, "default": 1},
        history="Tageswerte bis 365 Tage (öffentlich/Demo)",
        rate_limit="ca. 5–15 Aufrufe/Minute öffentlich; Demo-Schlüssel 30/Minute", per_minute=12,
        daily_limit=None, cost="öffentlich/Demo kostenlos",
        license="public", usage_rights="Quellenangabe 'Data provided by CoinGecko' erforderlich",
        docs_url="https://docs.coingecko.com/", host="api.coingecko.com", tested="live",
        notes="Aggregierter Preis über Handelsplätze, Cache ca. 1 Minute (keine Börsenkurse).",
    ),
    ProviderInfo(
        name="fred", label="FRED (Federal Reserve Bank of St. Louis)", key_secret="FRED_API_KEY",
        key_required=False, data_types=(MACRO,), asset_classes=("rate",), regions=("US", "GLOBAL"),
        delays={"default": None}, history="Vollständige Historie; Vintages (ALFRED) nur mit Schlüssel",
        rate_limit="120 Anfragen/Minute (API)", per_minute=60, daily_limit=None, cost="kostenlos",
        license="public", usage_rights="Öffentliche Daten; Quellenangabe, Urheberrechte Dritter je Reihe beachten",
        docs_url="https://fred.stlouisfed.org/docs/api/fred/", host="fred.stlouisfed.org", tested="live",
        notes="Ohne Schlüssel: fredgraph.csv (aktueller Datenstand, Vintage = Abrufdatum).",
    ),
    ProviderInfo(
        name="ecb", label="Europäische Zentralbank (Data Portal)", key_secret=None, key_required=False,
        data_types=(MACRO, FX_REF), asset_classes=("fx", "rate"), regions=("EU",),
        delays={"fx": None, "default": None}, history="Vollständige Historie", rate_limit="kein veröffentlichtes Limit",
        per_minute=30, daily_limit=None, cost="kostenlos", license="public",
        usage_rights="Wiederverwendung mit Quellenangabe (EZB)", docs_url="https://data.ecb.europa.eu/help/api/overview",
        host="data-api.ecb.europa.eu", tested="live",
        notes="Euro-Referenzkurse sind Fixings (ca. 14:10 MEZ), keine Marktschlusskurse.",
    ),
    ProviderInfo(
        name="bundesbank", label="Deutsche Bundesbank (Statistik-API)", key_secret=None, key_required=False,
        data_types=(MACRO,), asset_classes=("rate",), regions=("DE", "EU"), delays={"default": None},
        history="Vollständige Historie", rate_limit="kein veröffentlichtes Limit", per_minute=30, daily_limit=None,
        cost="kostenlos", license="public", usage_rights="Wiederverwendung mit Quellenangabe (Deutsche Bundesbank)",
        docs_url="https://www.bundesbank.de/de/statistiken/zeitreihen-datenbanken/hilfe-zu-sdmx-webservice",
        host="api.statistiken.bundesbank.de", tested="fixture",
    ),
    ProviderInfo(
        name="sec", label="SEC EDGAR", key_secret="SEC_USER_AGENT", key_required=True,
        data_types=(FUNDAMENTALS, FILINGS, INSIDER, HOLDINGS), asset_classes=("stock",), regions=("US",),
        delays={"default": None}, history="XBRL-Daten ab 2009; Einreichungen vollständig",
        rate_limit="max. 10 Anfragen/Sekunde (Fair Access)", per_minute=300, daily_limit=None, cost="kostenlos",
        license="public", usage_rights="Öffentliche US-Behördendaten; User-Agent mit Kontakt Pflicht",
        docs_url="https://www.sec.gov/search-filings/edgar-application-programming-interfaces",
        host="data.sec.gov", tested="fixture",
        notes="Point-in-time: Einreichungsdatum je Kennzahl; 13F sind Quartalsmeldungen, keine Live-Orders.",
    ),
    ProviderInfo(
        name="rss", label="RSS-Feeds (Herausgeber)", key_secret=None, key_required=False,
        data_types=(NEWS,), asset_classes=(), regions=("GLOBAL",), delays={"default": None},
        history="nur aktuelle Einträge des Feeds", rate_limit="höflich: je Feed höchstens alle 2–5 Minuten",
        per_minute=30, daily_limit=None, cost="kostenlos", license="public",
        usage_rights="Nur Überschrift, Anreißer und Link des Herausgebers; Volltext nicht übernommen",
        docs_url="https://www.rssboard.org/rss-specification", host="(je Feed)", tested="fixture",
    ),
    ProviderInfo(
        name="yahoo_public", label="Yahoo Finance", key_secret=None, key_required=False,
        data_types=(QUOTES, BARS_DAILY, BARS_INTRADAY, CORP_ACTIONS, SEARCH, FUNDAMENTALS),
        asset_classes=("stock", "etf", "index", "fx", "commodity", "crypto", "rate", "volatility"),
        regions=("US", "EU", "DE", "UK", "ASIA", "GLOBAL"),
        delays={"US": 0, "default": CONSERVATIVE_DELAY},
        history="Tageskurse Jahrzehnte, Intraday 7–60 Tage",
        rate_limit="unbekannt; konservativ 90/Minute", per_minute=90, daily_limit=None, cost="kostenlos",
        license="unofficial",
        usage_rights="Ohne Lizenzvertrag, keine Gewähr; nur private, nicht-kommerzielle Nutzung; "
                     "standardmäßig deaktiviert, im privaten Betrieb eingeschaltet",
        docs_url="(keine offizielle Dokumentation)", host="query1.finance.yahoo.com", tested="live",
        notes="Nur öffentliche chart/spark/search-Endpunkte und die Zeitreihen der Geschäftszahlen "
              "(fundamentals-timeseries); keine Crumb-/Cookie-geschützten Endpunkte.",
    ),
    # ---------------------------------------------------------------- weitere Quellen (CONTRACTS §10)
    ProviderInfo(
        name="youtube", label="YouTube (Data API v3 + Kanal-RSS)", key_secret="YOUTUBE_API_KEY", key_required=False,
        data_types=(NEWS,), asset_classes=(), regions=("GLOBAL",), delays={"default": None},
        history="API: beliebig zurück (Suche/Upload-Playlist); Kanal-RSS: nur die 15 neuesten Videos",
        rate_limit="Kontingent 10 000 Einheiten/Tag je Google-Projekt; search.list = 100 Einheiten, "
                   "videos/channels/playlistItems.list = 1 Einheit; Rücksetzung Mitternacht Pazifikzeit",
        per_minute=60, daily_limit=10_000,
        cost="kostenlos im Standardkontingent; Erhöhung nur per Google-Audit",
        license="licensed",
        usage_rights="YouTube API Services Terms & Developer Policies: nur Metadaten (Titel, Beschreibung, Kanal, "
                     "Statistiken) mit Link zum Video; keine Downloads, keine Transkript-Scraper; Daten max. "
                     "30 Tage ohne Aktualisierung speichern (Statistiken)",
        docs_url="https://developers.google.com/youtube/v3/docs", host="www.googleapis.com / www.youtube.com",
        tested="fixture",
        notes="Ohne Schlüssel nur öffentliche Kanal-RSS-Feeds (keine Suche, keine Statistiken außer Aufrufen). "
              "Video-Inhalte sind Meinungen, keine bestätigten Fakten.",
        extra={"quota_costs": {"search": 100, "videos": 1, "channels": 1, "playlistItems": 1},
               "key_optional_reason": "Kanal-RSS funktioniert ohne Schlüssel"},
    ),
    ProviderInfo(
        name="podcasts", label="Podcasts, Blogs, Newsletter (RSS/Atom)", key_secret=None, key_required=False,
        data_types=(NEWS,), asset_classes=(), regions=("GLOBAL",), delays={"default": None},
        history="nur Einträge im Feed", rate_limit="höflich: je Feed höchstens alle 15–60 Minuten",
        per_minute=30, daily_limit=None, cost="kostenlos", license="public",
        usage_rights="Nur Titel, Beschreibung und Link des Herausgebers; keine Audio-Downloads oder "
                     "Transkription fremder Inhalte; Paywall-Inhalte werden nicht umgangen",
        docs_url="https://podcasters.apple.com/support/823-podcast-requirements", host="(je Feed)",
        tested="fixture",
        notes="Feeds werden vom Nutzer gepflegt (social_sources.podcast_feeds); nichts vorbelegt.",
    ),
    ProviderInfo(
        name="reddit", label="Reddit (offizielle API, optional)", key_secret="REDDIT_CLIENT_ID", key_required=True,
        data_types=(NEWS,), asset_classes=(), regions=("GLOBAL",), delays={"default": None},
        history="Listings bis ca. 1000 Beiträge je Sortierung", rate_limit="≈100 Anfragen/Minute je OAuth-Client",
        per_minute=60, daily_limit=None,
        cost="kostenlos für nicht-kommerzielle Nutzung im freien Kontingent",
        license="licensed",
        usage_rights="Reddit Data API Terms: nur lesend, nicht-kommerziell, eindeutiger User-Agent, Inhalte "
                     "bleiben Eigentum der Verfasser (Anzeige mit Link); kein Training, kein Weiterverkauf",
        docs_url="https://support.reddithelp.com/hc/en-us/articles/16160319875092-Reddit-Data-API-Wiki",
        host="www.reddit.com / oauth.reddit.com", tested="fixture",
        notes="Standardmäßig deaktiviert. Forenbeiträge sind Meinungen/Gerüchte, nie Grundlage für Signale "
              "unterhalb der Seriositätsschwelle.",
        extra={"secrets": ["REDDIT_CLIENT_ID", "REDDIT_CLIENT_SECRET"]},
    ),
    ProviderInfo(
        name="x_twitter", label="X / Twitter", key_secret=None, key_required=True,
        data_types=(), asset_classes=(), regions=("GLOBAL",), delays={"default": None},
        history="–", rate_limit="–", per_minute=0, daily_limit=0,
        cost="kostenpflichtige API (Basic/Pro-Tarife); Lesezugriff nicht im Gratis-Tarif",
        license="licensed", usage_rights="X Developer Agreement – nur mit bezahltem Zugang",
        docs_url="https://developer.x.com/en/docs", host="api.x.com", tested="–",
        notes="Nicht implementiert (kostenpflichtige API). Kein Scraping.",
        extra={"implemented": False},
    ),
]}


def info(name: str) -> ProviderInfo:
    return PROVIDERS[name]


def _overrides(name: str) -> dict:
    try:
        cfg = settings_store.get("data") or {}
    except Exception:  # pragma: no cover - DB nicht initialisiert
        return {}
    return (cfg.get("entitlement_overrides") or {}).get(name) or {}


def implemented(name: str) -> bool:
    return bool(PROVIDERS[name].extra.get("implemented", True))


def enabled(name: str) -> bool:
    if not implemented(name):
        return False
    try:
        return settings_store.provider_enabled(name)
    except Exception:  # pragma: no cover
        return False


def configured(name: str) -> tuple[bool, str | None]:
    """(True, None) wenn nutzbar konfiguriert, sonst (False, deutsche Erklärung)."""
    p = PROVIDERS[name]
    if not implemented(name):
        return False, "kostenpflichtige API, nicht implementiert"
    for sec_name in p.extra.get("secrets") or []:
        if not settings_store.get_secret(sec_name):
            return False, f"{sec_name} fehlt"
    if p.key_secret and p.key_required:
        val = settings_store.get_secret(p.key_secret)
        if not val:
            if name == "sec":
                return False, "SEC verlangt einen User-Agent mit Kontaktadresse (SEC_USER_AGENT)"
            return False, f"{p.key_secret} fehlt"
        if name == "sec" and "@" not in val:
            return False, "SEC_USER_AGENT muss eine Kontakt-E-Mail enthalten"
    return True, None


def active(name: str) -> bool:
    return enabled(name) and configured(name)[0]


def segment(asset_class: str | None, region: str | None) -> str:
    if asset_class in ("fx", "crypto", "commodity", "index"):
        return asset_class
    if region == "US":
        return "US"
    if region in ("EU", "DE", "UK"):
        return "EU"
    return "default"


def delay_minutes(name: str, asset_class: str | None, region: str | None) -> int | None:
    """Verzögerung lt. Entitlement (Override > Segment > default). None = nur Tagesendwerte."""
    p = PROVIDERS[name]
    delays = dict(p.delays)
    delays.update(_overrides(name).get("delays") or {})
    seg = segment(asset_class, region)
    if seg in delays:
        return delays[seg]
    if asset_class in ("stock", "etf") and region in delays:
        return delays[region]
    return delays.get("default", CONSERVATIVE_DELAY)


def license_for(name: str) -> str:
    return PROVIDERS[name].license


def covers(name: str, asset_class: str | None, region: str | None, data_type: str) -> bool:
    p = PROVIDERS[name]
    if data_type not in p.data_types:
        return False
    if p.asset_classes and asset_class and asset_class not in p.asset_classes:
        return False
    if asset_class in ("stock", "etf") and "GLOBAL" not in p.regions and region and region not in p.regions:
        return False
    return True


def as_dict(name: str) -> dict[str, Any]:
    p = PROVIDERS[name]
    d = asdict(p)
    ov = _overrides(name)
    if ov.get("delays"):
        d["delays"] = {**d["delays"], **ov["delays"]}
        d["overridden"] = True
    d["enabled"] = enabled(name)
    ok, reason = configured(name)
    d["configured"] = ok
    d["configured_reason"] = reason
    d["active"] = d["enabled"] and ok
    d["implemented"] = implemented(name)
    if p.key_secret and not p.key_required:
        d["key_set"] = bool(settings_store.get_secret(p.key_secret))
    return d
