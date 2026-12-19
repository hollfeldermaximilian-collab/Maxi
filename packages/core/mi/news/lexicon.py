"""Deterministische Klassifikationsbasis (DE/EN): Stimmung, Informationsart, Ereignisgröße,
Glaubwürdigkeit der Quellen. Bewusst einfach und nachvollziehbar – ein LLM kann optional
verfeinern, ersetzt diese Basis aber nie.
"""
from __future__ import annotations

import re
from urllib.parse import urlsplit

from .text import fold, tokens

# --------------------------------------------------------------------------- Stimmung
_POS = """
gewinn gewinne gewinnsprung gewinnsteigerung rekord rekordgewinn rekordumsatz wachstum wachstumsstark steigt steigen
gestiegen anstieg zulegen legt zu legte zu erholt erholung erholen kursplus plus hoch hochgestuft hochstufung
kaufempfehlung übertrifft übertroffen besser als erwartet stark starke starker robust robuste optimistisch
zuversichtlich prognose angehoben anhebung erhöht erhöhung dividendenerhöhung aktienrückkauf rückkauf auftrag
großauftrag durchbruch zulassung genehmigung erfolgreich überzeugt boom rally aufschwung expansion profitabel
beat beats beating surge surges surged soar soars soared jump jumps jumped rally rallies gain gains gained rise rises
rose record strong stronger robust upbeat optimistic bullish upgrade upgraded outperform raises raised hike buyback
approval approved breakthrough wins won contract profit profitable growth grows grew expands expansion exceed exceeds
exceeded beats-estimates rebound rebounds recovered recovery boost boosts boosted positive
""".split()

_NEG = """
verlust verluste verlustreich einbruch eingebrochen bricht ein fällt fallen gefallen sinkt sinken gesunken rückgang
rutscht absturz abgestürzt crash kursrutsch minus tief tiefststand herabgestuft herabstufung abstufung verkaufsempfehlung
verfehlt enttäuscht enttäuschend schwach schwache schwacher schwäche gewinnwarnung umsatzwarnung prognosesenkung
gesenkt senkung kürzt kürzung stellenabbau entlassungen insolvenz pleite zahlungsunfähig klage klagen ermittlungen
razzia betrug skandal rückruf strafe bußgeld sanktionen streik lieferprobleme engpass rezession krise abschwung
pessimistisch besorgt sorge sorgen risiko warnung warnt dividendenkürzung abschreibung abschreibungen negativ
miss misses missed plunge plunges plunged slump slumps slumped fall falls fell drop drops dropped decline declines
declined sink sinks sank tumble tumbles tumbled loss losses weak weaker weakness downgrade downgraded underperform
cut cuts cutting layoffs layoff bankruptcy insolvency lawsuit probe investigation fraud scandal recall fine fined
sanctions strike shortage recession crisis slowdown bearish pessimistic concern concerns warning warns writedown
impairment negative selloff sell-off default defaults
""".split()

_NEGATORS = {fold(w) for w in "nicht kein keine keinen keiner kaum nie not no never without hardly".split()}

POSITIVE = {fold(w) for w in _POS}
NEGATIVE = {fold(w) for w in _NEG}


def sentiment(text: str) -> tuple[float | None, dict]:
    """Lexikonbasierte Stimmung in [-1, 1]; None, wenn kein Stimmungswort vorkommt."""
    toks = tokens(text, keep_stopwords=True)
    pos = neg = 0
    hits: list[str] = []
    for i, t in enumerate(toks):
        val = 1 if t in POSITIVE else (-1 if t in NEGATIVE else 0)
        if not val:
            continue
        window = toks[max(0, i - 3):i]
        if any(w in _NEGATORS for w in window):
            val = -val
        if val > 0:
            pos += 1
        else:
            neg += 1
        hits.append(t)
    total = pos + neg
    if total == 0:
        return None, {"positive": 0, "negative": 0, "terms": []}
    score = (pos - neg) / (total + 1.0)  # Glättung: ein einzelnes Wort ergibt ±0,5
    return round(max(-1.0, min(1.0, score)), 3), {"positive": pos, "negative": neg, "terms": hits[:12]}


def sentiment_label(score: float | None) -> str | None:
    if score is None:
        return None
    if score >= 0.15:
        return "positiv"
    if score <= -0.15:
        return "negativ"
    return "neutral"


# --------------------------------------------------------------------------- Informationsart
_RUMOR = re.compile(r"\b(gerücht\w*|insider\w* zufolge|kreisen zufolge|angeblich|soll\w* (angeblich )?(übernehmen|kaufen|"
                    r"verkaufen|prüfen)|erwägt|erwaegt|könnte|koennte|spekulation\w*|rumou?r\w*|reportedly|"
                    r"people familiar|sources say|sources said|according to (people|sources)|in talks|considering|"
                    r"weighs|explores|mulls|could|may be)\b", re.I)
_OPINION = re.compile(r"\b(kommentar|meinung|analyse:|einschätzung|gastbeitrag|kolumne|warum .* (sollten|muss)|"
                      r"opinion|commentary|column|op-ed|editorial|why .* should|view:|analysis:|we think|i think)\b", re.I)
_FORECAST = re.compile(r"\b(prognose\w*|erwart\w*|ausblick|kursziel\w*|schätz\w*|vorhersage|wird .* (steigen|fallen)|"
                       r"forecast\w*|expects?|expected|outlook|guidance|price target|estimates?|projects?|projected|"
                       r"predicts?|will (rise|fall|grow))\b", re.I)
_CONFIRMED = re.compile(r"\b(teilte mit|gab bekannt|meldet\w*|bestätigt\w*|veröffentlicht\w*|ad[- ]hoc|"
                        r"pressemitteilung|announced|announces|reported|reports|confirmed|confirms|said in a statement|"
                        r"filed|files)\b", re.I)


def info_type(title: str, summary: str = "") -> str:
    """bestaetigt | geruecht | meinung | prognose (Reihenfolge der Prüfung: Gerücht > Meinung > Prognose)."""
    text = f"{title}. {summary}"
    if _RUMOR.search(text):
        return "geruecht"
    if _OPINION.search(title) or _OPINION.search(summary[:200]):
        return "meinung"
    if _FORECAST.search(title):
        return "prognose"
    if _CONFIRMED.search(text):
        return "bestaetigt"
    if _FORECAST.search(summary):
        return "prognose"
    # Ohne eindeutiges Signal: Meldung einer Nachrichtenquelle über ein Ereignis.
    return "bestaetigt"


# --------------------------------------------------------------------------- Ereignisgröße
EVENT_KEYWORDS: dict[str, float] = {
    # groß
    "uebernahme": 0.9, "takeover": 0.9, "acquisition": 0.9, "acquire": 0.85, "merger": 0.9, "fusion": 0.85,
    "insolvenz": 1.0, "bankruptcy": 1.0, "pleite": 1.0, "gewinnwarnung": 0.9, "profit warning": 0.9,
    "zinsentscheid": 0.85, "rate decision": 0.85, "leitzins": 0.8, "interest rate": 0.6, "fed": 0.6, "ezb": 0.6, "ecb": 0.6,
    "rueckruf": 0.6, "recall": 0.6, "betrug": 0.8, "fraud": 0.8, "sanktionen": 0.7, "sanctions": 0.7,
    "quartalszahlen": 0.7, "earnings": 0.7, "quarterly results": 0.7, "jahreszahlen": 0.7, "bilanz": 0.5,
    "prognose angehoben": 0.75, "guidance": 0.65, "ausblick": 0.6, "outlook": 0.55,
    "ceo": 0.55, "vorstandschef": 0.55, "chef": 0.35, "ruecktritt": 0.6, "resigns": 0.6, "steps down": 0.6,
    "stellenabbau": 0.6, "layoffs": 0.6, "dividende": 0.45, "dividend": 0.45, "aktienrueckkauf": 0.5, "buyback": 0.5,
    "kapitalerhoehung": 0.7, "share offering": 0.65, "ipo": 0.6, "boersengang": 0.6, "aktiensplit": 0.45, "split": 0.3,
    "zulassung": 0.65, "approval": 0.6, "fda": 0.6, "klage": 0.5, "lawsuit": 0.5, "ermittlungen": 0.6, "probe": 0.55,
    "grossauftrag": 0.6, "contract": 0.35, "auftrag": 0.35, "streik": 0.5, "strike": 0.4,
    "rezession": 0.7, "recession": 0.7, "inflation": 0.5, "arbeitsmarkt": 0.45, "payrolls": 0.55, "zoelle": 0.6,
    "tariffs": 0.6, "handelskrieg": 0.7, "trade war": 0.7,
}


def event_size(text: str) -> tuple[float, list[str]]:
    """Größe des Ereignisses 0..1 aus Schlüsselbegriffen (höchster Treffer zählt, weitere leicht additiv)."""
    t = " " + " ".join(tokens(text, keep_stopwords=True)) + " "
    hits = sorted(((w, kw) for kw, w in EVENT_KEYWORDS.items() if f" {kw} " in t), reverse=True)
    if not hits:
        return 0.2, []
    top = hits[0][0] + 0.05 * (len(hits) - 1)
    return round(min(1.0, top), 3), [kw for _, kw in hits[:5]]


# --------------------------------------------------------------------------- Glaubwürdigkeit
# Bewertung der QUELLENGATTUNG (Primärquelle > Agentur/Leitmedium > Aggregator/Blog), nicht der Meinung.
CREDIBILITY_BY_DOMAIN: dict[str, float] = {
    "ecb.europa.eu": 1.0, "federalreserve.gov": 1.0, "bundesbank.de": 1.0, "sec.gov": 1.0, "destatis.de": 1.0,
    "bls.gov": 1.0, "bea.gov": 1.0, "eurostat.ec.europa.eu": 1.0, "bafin.de": 1.0,
    "reuters.com": 0.9, "apnews.com": 0.9, "dpa.com": 0.9, "bloomberg.com": 0.85, "ft.com": 0.85, "wsj.com": 0.85,
    "tagesschau.de": 0.85, "handelsblatt.com": 0.8, "faz.net": 0.8, "sueddeutsche.de": 0.75, "zeit.de": 0.75,
    "spiegel.de": 0.75, "cnbc.com": 0.75, "marketwatch.com": 0.7, "boerse-frankfurt.de": 0.8, "finanzen.net": 0.6,
    "boerse.de": 0.55, "seekingalpha.com": 0.45, "fool.com": 0.4, "benzinga.com": 0.5, "yahoo.com": 0.6,
    "investing.com": 0.55, "businesswire.com": 0.8, "prnewswire.com": 0.75, "globenewswire.com": 0.75, "dgap.de": 0.85,
    "eqs-news.com": 0.85,
    # Herausgeber, die Yahoo Finance bündelt (Einordnung, kein Wahrheitsurteil)
    "afp.com": 0.9, "dpa-afx.de": 0.85, "barrons.com": 0.8, "morningstar.com": 0.75, "fortune.com": 0.7,
    "nytimes.com": 0.8, "cnn.com": 0.7, "investopedia.com": 0.65, "kiplinger.com": 0.65, "investors.com": 0.6,
    "businessinsider.com": 0.6, "qz.com": 0.6, "coindesk.com": 0.6, "thestreet.com": 0.55, "decrypt.co": 0.5,
    "zacks.com": 0.45, "simplywall.st": 0.5, "tipranks.com": 0.45, "gurufocus.com": 0.45, "insidermonkey.com": 0.35,
    "marketbeat.com": 0.4, "investorplace.com": 0.4, "n-tv.de": 0.7, "theglobeandmail.com": 0.75,
    "foxbusiness.com": 0.6, "sherwood.news": 0.6, "stocktwits.com": 0.4, "telegraph.co.uk": 0.75,
    "bbc.com": 0.8, "theguardian.com": 0.75, "mtnewswires.com": 0.75, "powermag.com": 0.6, "theinformation.com": 0.75, "axios.com": 0.7,
    "247wallst.com": 0.4, "tikr.com": 0.4, "barchart.com": 0.45, "accesswire.com": 0.7, "newsfilecorp.com": 0.65,
}
# YouTube-Kanäle von Nachrichtensendern (Kanal-ID geprüft) – Video bleibt Video, aber redaktionell verantwortet
NEWS_CHANNELS: dict[str, tuple[str, float]] = {
    "UCrp_UI8XtuYfpiqluWLD7Lw": ("CNBC Television", 0.65),
    "UCIALMKvObZNtJ6AmdCLP7Lg": ("Bloomberg Television", 0.65),
}
CREDIBILITY_BY_SOURCE: dict[str, float] = {
    "ezb pressemitteilungen": 1.0, "federal reserve": 1.0, "tagesschau wirtschaft": 0.85, "cnbc top news": 0.75,
    "cnbc economy": 0.75, "marketwatch": 0.7, "reuters": 0.9, "dpa-afx": 0.85, "finnhub": 0.6,
}
DEFAULT_CREDIBILITY = 0.5


def credibility(url: str | None, source: str | None, overrides: dict | None = None) -> float:
    ov = {k.lower(): float(v) for k, v in (overrides or {}).items()}
    host = ""
    if url:
        try:
            host = (urlsplit(url).hostname or "").lower()
        except ValueError:
            host = ""
    if host.startswith("www."):
        host = host[4:]
    src = (source or "").strip().lower()
    for table in (ov, CREDIBILITY_BY_DOMAIN):
        if host in table:
            return table[host]
        for dom, val in table.items():
            if host.endswith("." + dom):
                return val
    for table in (ov, CREDIBILITY_BY_SOURCE):
        if src and src in table:
            return table[src]
    return DEFAULT_CREDIBILITY
