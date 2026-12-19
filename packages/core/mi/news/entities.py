"""Entitätsverknüpfung: Nachrichten -> Instrumente (Ticker, Namen, Aliase).

Regeln gegen Fehlzuordnungen:
* Namen werden ohne Rechtsformzusätze verglichen ("SAP SE" -> "sap"), mit Wortgrenzen.
* Reine Ticker zählen nur in eindeutigen Schreibweisen: "$AAPL", "(AAPL)", "NASDAQ: AAPL",
  "Xetra: SAP" oder als Großbuchstabenwort mit ≥ 3 Zeichen, das kein gewöhnliches Wort ist.
* Aliase können je Instrument in `instruments.meta["aliases"]` gepflegt werden.
"""
from __future__ import annotations

import re
import threading
import time
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import Instrument
from .text import fold

_LEGAL = re.compile(r"\b(ag|se|sa|nv|n\.v\.|plc|inc|inc\.|corp|corp\.|corporation|co|co\.|ltd|ltd\.|limited|llc|"
                    r"gmbh|kgaa|& co\.? kgaa|holding|holdings|group|gruppe|class [abc]|cl [abc]|vz|st|"
                    r"stammaktie|vorzugsaktie|aktiengesellschaft|the)\b", re.I)
_COMMON_UPPER = {"CEO", "CFO", "USA", "EU", "EZB", "ECB", "FED", "IPO", "ETF", "DAX", "GDP", "BIP", "KI", "AI", "USD",
                 "EUR", "GBP", "JPY", "CHF", "CNY", "OPEC", "NATO", "UN", "IMF", "IWF", "SEC", "FDA", "NYSE", "ALL", "NOW",
                 "ARE", "NEW", "ONE", "KEY", "FOR", "AND", "THE", "CAN", "LOW", "BIG", "WELL", "OUT", "TOP", "HAS", "WAS",
                 "NEWS", "ESG", "CPI", "PMI", "UK", "IFO", "ZEW", "MDAX", "SDAX", "TECDAX", "DOW"}
_ASSET_FOR_LINKING = {"stock", "etf", "fund", "crypto", "commodity", "index"}


@dataclass
class _Entry:
    instrument_id: int
    sector: str | None
    pattern: re.Pattern
    ticker_pattern: re.Pattern | None


def _name_variants(name: str) -> set[str]:
    base = fold(name)
    base = re.sub(r"[,()\.]", " ", base)
    stripped = re.sub(r"\s+", " ", _LEGAL.sub(" ", base)).strip(" -&")
    out = {stripped} if len(stripped) >= 3 else set()
    first = stripped.split(" ")[0] if stripped else ""
    # Erstes Wort nur, wenn markant (≥ 5 Zeichen) – "Deutsche", "Bank" usw. bleiben außen vor
    if len(first) >= 5 and first not in {"deutsche", "american", "general", "united", "international", "national",
                                         "first", "global", "royal", "china", "japan", "bank", "banco", "energy"}:
        out.add(first)
    return {v for v in out if v}


def _ticker_root(ticker: str) -> str:
    t = ticker.upper().split(".")[0].split("-")[0].split("=")[0]
    return t.lstrip("^")


class EntityIndex:
    def __init__(self, entries: list[_Entry]):
        self.entries = entries

    def match(self, text: str) -> list[int]:
        folded = fold(text)
        found: list[int] = []
        for e in self.entries:
            if e.pattern.search(folded) or (e.ticker_pattern is not None and e.ticker_pattern.search(text)):
                found.append(e.instrument_id)
        return found

    def sectors_for(self, ids: list[int]) -> list[str]:
        by_id = {e.instrument_id: e.sector for e in self.entries}
        return sorted({by_id[i] for i in ids if by_id.get(i)})


def build_index(db: Session) -> EntityIndex:
    rows = db.scalars(select(Instrument).where(Instrument.active.is_(True))).all()
    entries: list[_Entry] = []
    for inst in rows:
        if inst.asset_class not in _ASSET_FOR_LINKING:
            continue
        names = _name_variants(inst.name or "")
        for alias in (inst.meta or {}).get("aliases", []) or []:
            if isinstance(alias, str) and len(alias.strip()) >= 2:
                names.add(fold(alias.strip()))
        names = {n for n in names if n}
        if not names and not inst.ticker:
            continue
        alt = "|".join(sorted((re.escape(n) for n in names), key=len, reverse=True))
        pattern = re.compile(rf"(?<![a-z0-9])(?:{alt})(?![a-z0-9])") if alt else re.compile(r"(?!x)x")
        root = _ticker_root(inst.ticker or "")
        tpat = None
        if root and inst.asset_class in {"stock", "etf", "fund"} and len(root) >= 2:
            explicit = (rf"(?:\${re.escape(root)}\b|\({re.escape(root)}\)|"
                        rf"(?:NASDAQ|NYSE|Xetra|XETRA|ETR|FRA|LSE|Euronext)\s*:\s*{re.escape(root)}\b)")
            if len(root) >= 3 and root not in _COMMON_UPPER and not root.isdigit():
                explicit += rf"|(?<![A-Za-z0-9$]){re.escape(root)}(?![A-Za-z0-9])"
            tpat = re.compile(explicit)
        entries.append(_Entry(inst.id, inst.sector, pattern, tpat))
    return EntityIndex(entries)


_cache: dict[int, tuple[float, EntityIndex]] = {}
_lock = threading.Lock()


def index_for(db: Session, ttl: float = 300.0) -> EntityIndex:
    """Gecachter Index (5 min); Schlüssel ist die Engine, damit Tests isoliert bleiben."""
    key = id(db.get_bind())
    now = time.monotonic()
    with _lock:
        hit = _cache.get(key)
        if hit and now - hit[0] < ttl:
            return hit[1]
    idx = build_index(db)
    with _lock:
        _cache[key] = (now, idx)
    return idx


def invalidate() -> None:
    with _lock:
        _cache.clear()
