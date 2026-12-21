"""Wortfilter für nutzergenerierte Inhalte (App-Store-Richtlinie 1.2): grobe Beleidigungen, Hass-Begriffe und
sexuell explizite Begriffe auf Deutsch und Englisch werden abgelehnt (422 `inhalt_unzulaessig`).

Geprüft werden nur ganze Wörter (bzw. Wortfolgen) – „Klassenarbeit“ oder „Scunthorpe“ bleiben erlaubt. Vor dem
Vergleich wird der Text vereinheitlicht: Kleinschreibung, Umlaute (ä → ae, ß → ss), Akzente weg, typische Ersetzungen
in Wörtern mit Buchstaben (0 → o, 1 → i, 3 → e, 4 → a, 5 → s, @ → a, $ → s) und gedehnte Buchstaben („fiiick“).
Reine Zahlen werden nicht umgedeutet. Der Filter ist bewusst klein und ersetzt weder Melden/Blockieren noch die
Moderation; er hält nur das Offensichtliche ab.
"""
from __future__ import annotations

import re
import unicodedata

from .security import ApiError

MELDUNG = ("Das können wir so nicht veröffentlichen: Der Text enthält Wörter, die gegen die Community-Regeln verstoßen "
           "(Beleidigungen, Hass oder sexuelle Inhalte). Bitte formuliere ihn um.")

# Ganze Wörter bzw. Wortfolgen, bereits vereinheitlicht (klein, ohne Umlaute)
BEGRIFFE = frozenset({
    # Beleidigungen (de)
    "arschloch", "arschgeige", "wichser", "wixer", "hurensohn", "hurensoehne", "hure", "nutte", "fotze", "schlampe",
    "missgeburt", "spast", "spasti", "bastard", "drecksau", "fick dich", "verpiss dich", "halt die fresse",
    "arschloecher", "wichsern", "huren", "nutten", "fotzen", "schlampen", "missgeburten", "spasten",
    # Beleidigungen (en)
    "asshole", "bitch", "cunt", "dickhead", "motherfucker", "fucker", "fuck you", "fuck off", "retard", "whore",
    "slut", "kill yourself", "kys", "bitches", "whores", "sluts", "cunts", "assholes",
    # Hass (de/en)
    "neger", "nigger", "nigga", "kanake", "kanacke", "schwuchtel", "zigeuner", "judensau", "untermensch",
    "sieg heil", "heil hitler", "faggot", "fag", "kike", "spic", "chink", "tranny", "niggers", "faggots", "fags",
    # Sexuell explizit (de/en)
    "ficken", "fick", "fickt", "gefickt", "ficker", "wichsen", "titten", "porno", "pornos", "porn", "blowjob",
    "cumshot", "kinderficker", "pedo",
})

_LEET = str.maketrans({"0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "@": "a", "$": "s"})
_TOKEN = re.compile(r"[a-z0-9@$]+")
_HAS_LETTER = re.compile(r"[a-z@$]")
_RUN1 = re.compile(r"(.)\1+")
_RUN2 = re.compile(r"(.)\1{2,}")


def _collapse1(s: str) -> str:
    return _RUN1.sub(r"\1", s)


# Für gedehnte Schreibweisen: Begriffe ohne Doppelbuchstaben dürfen beliebig gedehnt sein („fiiick“), Begriffe mit
# Doppelbuchstaben nur ab dreifach („nutttte“) – sonst träfe z. B. „ass“ → „as“ ein normales Wort.
_EINFACH = frozenset(b for b in BEGRIFFE if _collapse1(b) == b)


def _fold(text: str) -> str:
    t = str(text).lower().replace("ä", "ae").replace("ö", "oe").replace("ü", "ue").replace("ß", "ss")
    return "".join(ch for ch in unicodedata.normalize("NFKD", t) if not unicodedata.combining(ch))


def _tokens(text: str) -> list[str]:
    toks = (tok.lstrip("@") for tok in _TOKEN.findall(_fold(text)))  # „@name“ ist eine Erwähnung, kein „a“
    return [tok.translate(_LEET) for tok in toks if _HAS_LETTER.search(tok)]


def _contains(seq: list[str], words: frozenset[str]) -> bool:
    if not seq:
        return False
    joined = f" {' '.join(seq)} "
    return any(f" {w} " in joined for w in words)


def anstoessig(text: str | None) -> bool:
    """True, wenn der Text einen der Begriffe als ganzes Wort (bzw. ganze Wortfolge) enthält."""
    toks = _tokens(text or "")
    if not toks:
        return False
    return (_contains(toks, BEGRIFFE) or _contains([_RUN2.sub(r"\1\1", t) for t in toks], BEGRIFFE)
            or _contains([_collapse1(t) for t in toks], _EINFACH))


def pruefen(*texte: str | None) -> None:
    """Wirft 422 `inhalt_unzulaessig`, wenn einer der Texte anstößig ist."""
    if any(anstoessig(t) for t in texte):
        raise ApiError(422, "inhalt_unzulaessig", MELDUNG)


# ------------------------------------------------------------------ Gemeinsamer Speicher (Community)
# Nur Felder mit selbst geschriebenem Text; Kennungen, Zeiten, Routen und Zahlen werden nie geprüft.
TEXT_FELDER = frozenset({"display_name", "handle", "bio", "text", "title", "name", "notes", "note", "description",
                         "exercises", "prs"})


def _texte(doc, out: set[str]) -> set[str]:
    if isinstance(doc, dict):
        for k, v in doc.items():
            if k in TEXT_FELDER and isinstance(v, str):
                out.add(v)
            elif k in TEXT_FELDER and isinstance(v, list):
                out.update(x for x in v if isinstance(x, str))
            if isinstance(v, (dict, list)):
                _texte(v, out)
    elif isinstance(doc, list):
        for v in doc:
            if isinstance(v, (dict, list)):
                _texte(v, out)
    return out


def neue_texte_pruefen(alt: dict | None, neu: dict) -> None:
    """Prüft nur Texte, die in der neuen Fassung dazugekommen sind – ältere Inhalte blockieren kein Speichern."""
    vorher = _texte(alt, set()) if alt else set()
    pruefen(*(t for t in _texte(neu, set()) if t not in vorher))
