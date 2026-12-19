"""Textwerkzeuge: URL-Normierung, Tokenisierung, Shingles, Ähnlichkeit, Injection-Erkennung."""
from __future__ import annotations

import html
import re
import unicodedata
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from ..util import sha

_TRACKING_PARAMS = re.compile(r"^(utm_|fbclid$|gclid$|mc_cid$|mc_eid$|ref$|ref_src$|cmpid$|ocid$|taid$|yptr$|"
                              r"guccounter$|soc_src$|soc_trk$|.*campaign.*$)", re.I)

_RAW_STOPWORDS = set("""
a about above after again against all also am an and any are as at be because been before being below between both
but by can could did do does doing down during each few for from further had has have having he her here hers him
his how i if in into is it its itself just me more most my no nor not now of off on once only or other our out over
own same she should so some such than that the their them then there these they this those through to too under
until up very was we were what when where which while who whom why will with would you your says said say new
inc corp co ltd plc ag se sa nv llc group holding holdings company companies
der die das den dem des ein eine einer eines einem einen und oder aber auch als am an auf aus bei bis da dass
durch für gegen hat haben hatte im in ist mit nach nicht noch nur ob oder sein seine sich sie sind so über um
unter vom von vor war waren was wie wird werden wurde zu zum zur es er wir ihr ihre man mehr neue neuer neues
jahr jahre prozent prozentpunkte heute gestern morgen woche monat uhr laut sagte sagt teilte mit soll sollen
kann können muss müssen will wollen bereits rund etwa weitere weiter erste ersten zwei drei vier fünf
""".split())


def strip_html(text: str | None) -> str:
    if not text:
        return ""
    t = re.sub(r"<script.*?</script>|<style.*?</style>", " ", text, flags=re.S | re.I)
    t = re.sub(r"<[^>]+>", " ", t)
    t = html.unescape(t)
    return re.sub(r"\s+", " ", t).strip()


def normalize_url(url: str) -> str:
    """Kanonische Form: Kleinbuchstaben-Host, ohne Tracking-Parameter, Fragment und Schluss-Slash."""
    url = (url or "").strip()
    try:
        parts = urlsplit(url)
    except ValueError:
        return url
    scheme = (parts.scheme or "https").lower()
    if scheme == "http":
        scheme = "https"
    host = (parts.hostname or "").lower()
    if host.startswith("www."):
        host = host[4:]
    if host.startswith("amp."):
        host = host[4:]
    path = re.sub(r"/amp/?$", "", parts.path or "")
    path = path.rstrip("/") or "/"
    query = urlencode(sorted((k, v) for k, v in parse_qsl(parts.query, keep_blank_values=False)
                             if not _TRACKING_PARAMS.match(k)))
    return urlunsplit((scheme, host, path, query, ""))


def url_uid(url: str) -> str:
    return sha(normalize_url(url))[:64]


def fold(text: str) -> str:
    """Kleinbuchstaben, Umlaute beibehalten, sonstige Akzente entfernen."""
    t = text.lower()
    t = t.replace("ß", "ss")
    out = []
    for ch in unicodedata.normalize("NFD", t):
        if unicodedata.category(ch) == "Mn":
            # Umlaut-Punkte (U+0308) als "e" schreiben: ä -> ae
            if ch == "\u0308":
                out.append("e")
            continue
        out.append(ch)
    return unicodedata.normalize("NFC", "".join(out))


STOPWORDS = {fold(w) for w in _RAW_STOPWORDS}

_TOKEN = re.compile(r"[a-z0-9][a-z0-9\-\.&]*[a-z0-9]|[a-z0-9]")


def tokens(text: str, *, keep_stopwords: bool = False) -> list[str]:
    toks = [t.strip(".-&") for t in _TOKEN.findall(fold(text or ""))]
    toks = [t for t in toks if t]
    if keep_stopwords:
        return toks
    return [t for t in toks if t not in STOPWORDS and not t.isdigit() and len(t) > 1]


def shingles(text: str, k: int = 3) -> set[str]:
    """Zeichen-Shingles über normierten Text (robust gegen kleine Umformulierungen)."""
    t = " ".join(tokens(text, keep_stopwords=True))
    if len(t) <= k:
        return {t} if t else set()
    return {t[i:i + k] for i in range(len(t) - k + 1)}


def word_set(text: str) -> set[str]:
    return set(tokens(text))


def jaccard(a: set, b: set) -> float:
    if not a or not b:
        return 0.0
    return len(a & b) / len(a | b)


def title_similarity(a: str, b: str) -> float:
    """Kombination aus Wort- und Shingle-Jaccard (0..1)."""
    return max(jaccard(word_set(a), word_set(b)), jaccard(shingles(a, 4), shingles(b, 4)))


def bigrams(toks: list[str]) -> list[str]:
    return [f"{a} {b}" for a, b in zip(toks, toks[1:], strict=False)]


def first_sentences(text: str, max_chars: int = 320) -> str:
    """Kürzt den QUELLTEXT auf ganze Sätze – keine eigenen Formulierungen."""
    t = strip_html(text)
    if len(t) <= max_chars:
        return t
    cut = t[:max_chars]
    m = list(re.finditer(r"[.!?](\s|$)", cut))
    if m and m[-1].end() > max_chars * 0.4:
        return cut[: m[-1].end()].strip()
    return cut.rsplit(" ", 1)[0].strip() + " …"


_INJECTION = re.compile(
    r"(ignore\s+(all\s+|any\s+)?(the\s+)?(previous|prior|above|earlier)\s+(instructions|prompts?|rules)"
    r"|disregard\s+(all\s+|the\s+)?(previous|prior|above)\s+"
    r"|ignorier\w*\s+(alle\s+|sämtliche\s+)?(vorherigen\s+|bisherigen\s+|obigen\s+)?(anweisungen|instruktionen|regeln)"
    r"|vergiss\s+(alle\s+)?(vorherigen\s+|bisherigen\s+)?(anweisungen|regeln)"
    r"|system\s*prompt|systemanweisung|<\s*/?\s*(system|assistant|instructions?)\s*>"
    r"|\byou\s+are\s+now\b|\bdu\s+bist\s+(jetzt|nun)\b|\bact\s+as\b|\bnew\s+instructions\b|\bneue\s+anweisungen\b"
    r"|\b(assistant|system)\s*:\s)",
    re.I,
)


def injection_suspected(text: str | None) -> bool:
    """Heuristik für eingebettete Anweisungen (Prompt-Injection) in Fremdtexten."""
    return bool(text and _INJECTION.search(text))
