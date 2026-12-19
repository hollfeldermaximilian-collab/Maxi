"""Bausteine der Gesamtmarkt-Analyse: je Bereich Fakten mit Quellen (regelbasiert, keine Prognose).

Jeder Fakt trägt seine Quellen (`sources`) mit Anbieter, Lizenz, Datenzeit und – wo möglich – einem
Verweis auf die Originalreihe. Ob ein Fakt angezeigt werden darf, entscheidet erst die Lesefunktion
je Betrachter (`mi.markets.analysis.analysis_view`): Fakten aus Quellen ohne öffentliches
Anzeigerecht sieht nur der Eigentümer. Berechnete Fakten (`derived`) aus lizenzierten Kursdaten
brauchen zusätzlich das "Derived Data"-Recht (`PUBLIC_DISPLAY_DERIVED`).

Alle Zahlen stammen aus der Datenbank; fehlt eine Reihe, steht sie unter „Fehlende Daten“ –
es wird nichts geschätzt oder ergänzt.
"""
from __future__ import annotations

from collections import Counter
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..data import provider_info
from ..macro import catalog
from ..macro import read as macro_read
from ..models import News, Quote
from ..util import iso
from .assets import asset_list, crypto_global
from .breadth import breadth
from .common import universe_members
from .fmt import date_de, num_de, pct_de
from .movers import movers
from .overview import overview
from .rotation import rotation

USABLE = {"live", "verzoegert", "schluss", "demo"}

SECTIONS: list[tuple[str, str]] = [
    ("aktien", "Aktien & Indizes"),
    ("etf", "ETFs & Fonds"),
    ("zinsen", "Zinsen & Anleihen"),
    ("konjunktur", "Inflation & Konjunktur"),
    ("devisen", "Devisen"),
    ("rohstoffe", "Rohstoffe"),
    ("krypto", "Krypto"),
    ("nachrichten", "Nachrichtenlage"),
]
SECTION_TITLES = dict(SECTIONS)

MONTHS = ["Jan.", "Feb.", "März", "Apr.", "Mai", "Juni", "Juli", "Aug.", "Sep.", "Okt.", "Nov.", "Dez."]


def period_de(d: date | None, freq: str) -> str:
    if d is None:
        return "–"
    if freq == "m":
        return f"{MONTHS[d.month - 1]} {d.year}"
    if freq == "q":
        return f"Q{(d.month - 1) // 3 + 1} {d.year}"
    return date_de(d)


def pp_de(v: float | None, digits: int = 2) -> str:
    """Prozentpunkte mit Vorzeichen."""
    if v is None:
        return "–"
    sign = "+" if v > 0 else ("−" if v < 0 else "±")
    return f"{sign}{num_de(abs(v), digits)} Pp."


# --------------------------------------------------------------------------- Quellen
def quote_source(row: dict, label: str | None = None) -> dict:
    fr = row.get("freshness") or {}
    return {"kind": "quote", "provider": fr.get("provider"), "license": fr.get("license"),
            "as_of": fr.get("event_time"), "label": label or row.get("name") or row.get("ticker"),
            "ref": f"quote:{row.get('instrument_id')}", "url": provider_info.homepage(fr.get("provider"))}


def macro_source(sd: catalog.SeriesDef, ref_date: date | None) -> dict:
    return {"kind": "macro", "provider": sd.provider, "license": sd.license,
            "as_of": datetime(ref_date.year, ref_date.month, ref_date.day) if ref_date else None,
            "label": sd.name, "ref": f"macro:{sd.series_id}", "url": provider_info.series_url(sd.provider, sd.key)}


def news_source(n: News) -> dict:
    return {"kind": "news", "provider": n.provider or "rss", "license": "headline",
            "as_of": n.published_at or n.received_at, "label": n.source or "Nachrichtenquelle",
            "ref": f"news:{n.id}", "url": n.url}


def _dedupe(sources: list[dict]) -> list[dict]:
    seen, out = set(), []
    for s in sources:
        k = (s.get("kind"), s.get("provider"), s.get("license"), s.get("ref"))
        if k not in seen:
            seen.add(k)
            out.append(s)
    return out


def provider_sources(db: Session, instrument_ids: list[int], label: str) -> list[dict]:
    """Je Anbieter/Lizenz eine Quelle für Berechnungen über viele Kurse (z. B. Marktbreite)."""
    if not instrument_ids:
        return []
    rows = db.execute(select(Quote.provider, Quote.license, Quote.event_time)
                      .where(Quote.instrument_id.in_(instrument_ids), Quote.price.is_not(None))).all()
    newest: dict[tuple, datetime | None] = {}
    for p, lic, t in rows:
        k = (p, lic)
        if t is not None and (newest.get(k) is None or t > newest[k]):
            newest[k] = t
        newest.setdefault(k, t)
    return [{"kind": "quote", "provider": p, "license": lic, "as_of": t, "label": label,
             "ref": f"quotes:{label}", "url": provider_info.homepage(p)} for (p, lic), t in sorted(
                 newest.items(), key=lambda kv: str(kv[0][0]))]


# --------------------------------------------------------------------------- Sammelbehälter
@dataclass
class Section:
    key: str
    facts: list[dict] = field(default_factory=list)
    missing: list[str] = field(default_factory=list)
    summary: str | None = None
    summary_sources: list[dict] = field(default_factory=list)
    summary_derived: bool = True
    usable: int = 0  # Zahl verwertbarer Eingaben (für Abdeckung)

    def fact(self, text: str, sources: list[dict], *, derived: bool = False, payload: dict | None = None,
             kind: str = "fakt") -> dict:
        f = {"kind": kind, "section": self.key, "text": text, "derived": derived, "sources": _dedupe(sources),
             "payload": payload or {}}
        self.facts.append(f)
        return f

    def summarize(self, text: str | None, sources: list[dict] | None = None, *, derived: bool = True) -> None:
        self.summary = text
        self.summary_sources = _dedupe(sources if sources is not None else [s for f in self.facts for s in f["sources"]])
        self.summary_derived = derived


def _usable_row(r: dict) -> bool:
    st = (r.get("freshness") or {}).get("status")
    return st in USABLE and r.get("price") is not None


# --------------------------------------------------------------------------- Aktien & Indizes
def build_stocks(db: Session, now: datetime) -> Section:
    sec = Section("aktien")
    ov = overview(db, now)
    usable_rows = []
    no_source: list[str] = []
    for r in ov["headline"]:
        st = (r.get("freshness") or {}).get("status")
        name = r.get("display_name") or r.get("name")
        if not r.get("configured") or st == "keine_quelle" or r.get("price") is None:
            no_source.append(name)
            continue
        if st == "veraltet":
            sec.missing.append(f"{name}: Daten veraltet ({(r.get('freshness') or {}).get('label')})")
            continue
        if r.get("change_pct") is None:
            sec.missing.append(f"{name}: Referenzschluss fehlt")
            continue
        usable_rows.append(r)
        sec.fact(f"{name} {num_de(r['price'])} ({pct_de(r['change_pct'])} ggü. Schluss vom "
                 f"{date_de(r.get('reference_date'))})", [quote_source(r, name)],
                 payload={"instrument_id": r["instrument_id"], "price": r["price"],
                          "reference_close": r.get("reference_close"), "reference_date": r.get("reference_date"),
                          "change_pct": r["change_pct"]})
    if no_source:
        shown = ", ".join(no_source[:4]) + (" …" if len(no_source) > 4 else "")
        sec.missing.insert(0, f"{len(no_source)} von {len(ov['headline'])} Leitindizes ohne (öffentlich anzeigbare) "
                              f"Kursquelle: {shown}" if len(no_source) > 1 else f"{no_source[0]}: keine Kursquelle")
    for v in ov.get("volatility", []):
        if _usable_row(v):
            sec.fact(f"{v['name']} bei {num_de(v['price'])} ({pct_de(v.get('change_pct'))})", [quote_source(v)],
                     payload={"instrument_id": v["instrument_id"], "price": v["price"],
                              "change_pct": v.get("change_pct")})
    for uni in ("DAX", "S&P 500"):
        b = breadth(db, uni, now=now)
        if b["with_quote"]:
            txt = f"Marktbreite {uni}: {b['advancers']} Steiger, {b['decliners']} Fallende"
            if b["pct_above_sma200"] is not None:
                txt += f"; {num_de(b['pct_above_sma200'], 0)} % über der 200-Tage-Linie (n={b['n_sma200']})"
            ids = [i.id for i in universe_members(db, uni, "stock")]
            sec.fact(txt, provider_sources(db, ids, f"Kurse der {uni}-Werte"), derived=True,
                     payload={k: b[k] for k in ("advancers", "decliners", "unchanged", "pct_above_sma50",
                                                "pct_above_sma200", "n_sma200", "with_quote")})
    rot = rotation(db, None, now=now)
    if rot["items"]:
        lead, lag = rot["items"][0], rot["items"][-1]
        ids = [i.id for i in universe_members(db, None, "stock")]
        sec.fact(f"Relativ stärkster Sektor: {lead['sector']} (RS-Ratio {num_de(lead['rs_ratio'], 1)}, "
                 f"{lead['quadrant_label']}); schwächster: {lag['sector']} (RS-Ratio {num_de(lag['rs_ratio'], 1)})",
                 provider_sources(db, ids, "Kurse der erfassten Aktien"), derived=True,
                 payload={"leader": {k: lead[k] for k in ("sector", "rs_ratio", "rs_momentum")},
                          "laggard": {k: lag[k] for k in ("sector", "rs_ratio", "rs_momentum")}})
    mv = movers(db, None, now=now, limit=3)
    for label, key in (("Stärkster Wert", "gainers"), ("Schwächster Wert", "losers")):
        if mv[key]:
            m = mv[key][0]
            sec.fact(f"{label} (liquide Aktien): {m['name']} {pct_de(m['change_pct'])}", [quote_source(m)],
                     payload={"instrument_id": m["instrument_id"], "change_pct": m["change_pct"]})
    n = len(usable_rows)
    sec.usable = n
    if n:
        up = sum(1 for r in usable_rows if r["change_pct"] > 0)
        down = sum(1 for r in usable_rows if r["change_pct"] < 0)
        avg = sum(r["change_pct"] for r in usable_rows) / n
        tone = "überwiegend fester" if up > down else ("überwiegend schwächer" if down > up else "uneinheitlich")
        sec.summarize(f"Leitindizes {tone}: {up} von {n} mit aktuellen Daten im Plus, {down} im Minus "
                      f"(Durchschnitt {pct_de(avg)}).", [quote_source(r) for r in usable_rows])
    elif sec.facts:
        sec.usable = 1
    return sec


# --------------------------------------------------------------------------- ETFs & Fonds
def build_etfs(db: Session, now: datetime) -> Section:
    sec = Section("etf")
    data = asset_list(db, ["etf", "fund"], now, spark_days=0)
    rows = [r for r in data["items"] if _usable_row(r) and r.get("change_pct") is not None]
    total = len(data["items"])
    if not rows:
        if total:
            sec.missing.append(f"ETFs & Fonds: keine aktuellen Kurse für {total} erfasste Werte")
        return sec
    sec.usable = len(rows)
    up = sum(1 for r in rows if r["change_pct"] > 0)
    down = sum(1 for r in rows if r["change_pct"] < 0)
    avg = sum(r["change_pct"] for r in rows) / len(rows)
    srcs = [quote_source(r) for r in rows]
    sec.fact(f"{up} von {len(rows)} ETFs/Fonds mit aktuellen Kursen im Plus, {down} im Minus "
             f"(ungewichteter Durchschnitt {pct_de(avg)} ggü. Referenzschluss)", srcs, derived=True,
             payload={"up": up, "down": down, "n": len(rows), "avg_change_pct": avg})
    groups: dict[str, list[dict]] = {}
    for r in rows:
        groups.setdefault(r.get("category") or "Sonstige", []).append(r)
    cat = sorted(((g, sum(x["change_pct"] for x in rs) / len(rs), rs) for g, rs in groups.items()),
                 key=lambda t: -t[1])
    if len(cat) >= 2:
        top = ", ".join(f"{g} {pct_de(v)}" for g, v, _ in cat[:3])
        low = ", ".join(f"{g} {pct_de(v)}" for g, v, _ in reversed(cat[-3:]))
        sec.fact(f"Stärkste ETF-Gruppen heute: {top}; schwächste: {low}", srcs, derived=True,
                 payload={"groups": {g: v for g, v, _ in cat}})
    best = max(rows, key=lambda r: r["change_pct"])
    worst = min(rows, key=lambda r: r["change_pct"])
    sec.fact(f"Stärkster ETF: {best['name']} {pct_de(best['change_pct'])}; schwächster: {worst['name']} "
             f"{pct_de(worst['change_pct'])}", [quote_source(best), quote_source(worst)],
             payload={"best": best["instrument_id"], "worst": worst["instrument_id"]})
    with_1m = [r for r in rows if (r.get("returns") or {}).get("1m") is not None]
    if len(with_1m) >= 3:
        b1 = max(with_1m, key=lambda r: r["returns"]["1m"])
        w1 = min(with_1m, key=lambda r: r["returns"]["1m"])
        sec.fact(f"Über einen Monat: {b1['name']} {pct_de(b1['returns']['1m'])} (stärkster), "
                 f"{w1['name']} {pct_de(w1['returns']['1m'])} (schwächster)",
                 [quote_source(b1), quote_source(w1)], derived=True,
                 payload={"best_1m": b1["instrument_id"], "worst_1m": w1["instrument_id"]})
    if total > len(rows):
        sec.missing.append(f"ETFs & Fonds: {total - len(rows)} von {total} ohne aktuellen Kurs")
    tone = "überwiegend fester" if up > down else ("überwiegend schwächer" if down > up else "uneinheitlich")
    lead = f"; vorn: {cat[0][0]} ({pct_de(cat[0][1])})" if len(cat) >= 2 else ""
    sec.summarize(f"ETFs {tone} ({up} im Plus, {down} im Minus){lead}.", srcs)
    return sec


# --------------------------------------------------------------------------- Makro-Hilfen
def _summary(db: Session, series_id: str) -> tuple[catalog.SeriesDef, dict] | None:
    sd = catalog.get(series_id)
    if sd is None or not sd.available:
        return None
    s = macro_read.summary(db, sd)
    if s.get("status") != "ok" or not s.get("latest"):
        return None
    return sd, s


def _stale(s: dict) -> bool:
    return (s.get("freshness") or {}).get("status") == "veraltet"


def _ref(s: dict) -> date:
    return date.fromisoformat(s["latest"]["ref_date"])


def policy_rate(db: Session, series_id: str, today: date) -> dict | None:
    """Leitzins als Stufenreihe: gültiger Satz (mit Datum der letzten Änderung) und – falls die Notenbank
    bereits eine Änderung mit späterem Gültigkeitsdatum veröffentlicht hat – der beschlossene neue Satz."""
    got = _summary(db, series_id)
    if got is None:
        return None
    sd, _s = got
    hist = macro_read.history(db, series_id, start=today - timedelta(days=10 * 365))
    past = [(d, v) for d, v in hist if d <= today]
    if not past:
        return None
    cur_d, cur = past[-1]
    since = cur_d
    for d, v in reversed(past):
        if abs(v - cur) > 1e-9:
            break
        since = d
    known_since = since != past[0][0]
    nxt = next(((d, v) for d, v in hist if d > today and abs(v - cur) > 1e-9), None)
    return {"sd": sd, "value": cur, "date": cur_d, "since": since if known_since else None, "next": nxt}


def _value_before(db: Session, series_id: str, days: int) -> tuple[date, float] | None:
    hist = macro_read.history(db, series_id, start=date.today() - timedelta(days=days + 40))
    if len(hist) < 2:
        return None
    target = hist[-1][0] - timedelta(days=days)
    cand = [(d, v) for d, v in hist if d <= target]
    return cand[-1] if cand else None


# --------------------------------------------------------------------------- Zinsen & Anleihen
def build_rates(db: Session, now: datetime) -> Section:
    sec = Section("zinsen")
    parts = []
    for sid, short in (("ECB:FM/B.U2.EUR.4F.KR.DFR.LEV", "EZB-Einlagesatz"),
                       ("FRED:DFEDTARU", "Fed-Leitzins (Obergrenze)")):
        pr = policy_rate(db, sid, now.date())
        if pr is None:
            sec.missing.append(f"{short}: keine Daten")
            continue
        sd, v = pr["sd"], pr["value"]
        txt = f"{sd.name}: {num_de(v)} %" + (f" (gilt seit {date_de(pr['since'])})" if pr["since"] else "")
        part = f"{short} {num_de(v)} %"
        if pr["next"]:
            nd, nv = pr["next"]
            txt += f"; beschlossen: {num_de(nv)} % ab {date_de(nd)}"
            part += f" (ab {date_de(nd)}: {num_de(nv)} %)"
        sec.fact(txt, [macro_source(sd, pr["date"])],
                 payload={"series_id": sid, "value": v, "since": iso(pr["since"]) if pr["since"] else None,
                          "next": {"date": iso(pr["next"][0]), "value": pr["next"][1]} if pr["next"] else None})
        parts.append(part)
        sec.usable += 1
    got = _summary(db, "ECB:EST/B.EU000A2X2A25.WT")
    if got:
        sd, s_ = got
        v = s_["latest"]["value"]
        sec.fact(f"Euro-Kurzfristzins €STR (Tagesgeld unter Banken): {num_de(v, 3)} % am {date_de(_ref(s_))}",
                 [macro_source(sd, _ref(s_))], payload={"series_id": sd.series_id, "value": v})
        sec.usable += 1
    got = _summary(db, "ECB:IRS/M.DE.L.L40.CI.0000.EUR.N.Z")
    if got:
        sd, s_ = got
        v = s_["latest"]["value"]
        prev = (s_.get("previous") or {}).get("value")
        txt = f"Rendite 10-jähriger Bundesanleihen: {num_de(v)} % (Durchschnitt {period_de(_ref(s_), 'm')}"
        txt += f"; davor {num_de(prev)} %)" if prev is not None else ")"
        sec.fact(txt, [macro_source(sd, _ref(s_))], payload={"series_id": sd.series_id, "value": v})
        sec.usable += 1
        parts.append(f"Bundesanleihen 10 J. {num_de(v)} %")
    # Euroraum-Zinskurve (EZB, AAA-Staatsanleihen)
    y2 = _summary(db, "ECB:YC/B.U2.EUR.4F.G_N_A.SV_C_YM.SR_2Y")
    y10 = _summary(db, "ECB:YC/B.U2.EUR.4F.G_N_A.SV_C_YM.SR_10Y")
    if y10:
        sd, s = y10
        v = s["latest"]["value"]
        before = _value_before(db, sd.series_id, 30)
        txt = f"Rendite 10-jähriger Euro-Staatsanleihen (AAA): {num_de(v)} %"
        if before:
            txt += f" ({pp_de(v - before[1])} ggü. {date_de(before[0])})"
        sec.fact(txt, [macro_source(sd, _ref(s))], payload={"series_id": sd.series_id, "value": v})
        sec.usable += 1
    else:
        sec.missing.append("Rendite Euro-Staatsanleihen 10 J.: keine Daten")
    if y2 and y10:
        (sd2, s2), (sd10, s10) = y2, y10
        spread = s10["latest"]["value"] - s2["latest"]["value"]
        shape = ("normal (lange Laufzeiten rentieren höher)" if spread > 0.1 else
                 ("invertiert (kurze Laufzeiten rentieren höher)" if spread < -0.1 else "nahezu flach"))
        sec.fact(f"Zinskurve Euroraum 10 J. minus 2 J.: {pp_de(spread)} – {shape}",
                 [macro_source(sd10, _ref(s10)), macro_source(sd2, _ref(s2))], derived=True,
                 payload={"spread": spread})
        parts.append(f"Zinskurve Euroraum {shape.split(' (')[0]}")
    got = _summary(db, "FRED:T10Y2Y")
    if got:
        sd, s = got
        v = s["latest"]["value"]
        sec.fact(f"Zinskurve USA 10 J. minus 2 J.: {pp_de(v)} ({date_de(_ref(s))})", [macro_source(sd, _ref(s))],
                 payload={"series_id": sd.series_id, "value": v})
    if parts:
        sec.summarize("; ".join(parts) + ".")
    return sec


# --------------------------------------------------------------------------- Inflation & Konjunktur
def build_economy(db: Session, now: datetime) -> Section:
    sec = Section("konjunktur")
    parts = []
    hicp = None
    for sid, short in (("ECB:HICP/M.U2.N.000000.4D0.ANR", "Inflation Euroraum"),
                       ("ECB:HICP/M.U2.N.XEF000.4D0.ANR", "Kerninflation Euroraum"),
                       ("ECB:LFSI/M.I10.S.UNEHRT.TOTAL0.15_74.T", "Arbeitslosigkeit Euroraum"),
                       ("ECB:MNA/Q.Y.I10.W2.S1.S1.B.B1GQ._Z._Z._Z.EUR.LR.GY", "Wachstum Euroraum"),
                       ("ECB:HICP/M.DE.N.000000.4D0.ANR", "Inflation Deutschland"),
                       ("ECB:LFSI/M.DE.S.UNEHRT.TOTAL0.15_74.T", "Arbeitslosigkeit Deutschland"),
                       ("ECB:MNA/Q.Y.DE.W2.S1.S1.B.B1GQ._Z._Z._Z.XDC.LR.GY", "Wachstum Deutschland"),
                       ("FRED:CPIAUCSL", "Inflation USA"),
                       ("FRED:UNRATE", "Arbeitslosigkeit USA")):
        got = _summary(db, sid)
        if got is None:
            if sid.startswith("ECB:"):
                sec.missing.append(f"{short}: keine Daten")
            continue
        sd, s = got
        if _stale(s):
            sec.missing.append(f"{short}: letzter Wert {period_de(_ref(s), sd.frequency)} (veraltet)")
        v = s["latest"]["value"]
        prev = (s.get("previous") or {}).get("value")
        unit = "%" if (sd.display_unit or sd.unit or "").startswith("%") else (sd.display_unit or sd.unit)
        txt = f"{sd.name}: {num_de(v, 1)} {unit} ({period_de(_ref(s), sd.frequency)}"
        txt += f"; davor {num_de(prev, 1)} {unit})" if prev is not None else ")"
        if sid == "ECB:HICP/M.U2.N.000000.4D0.ANR":
            hicp = (sd, s)
            rel = "über" if v > 2.05 else ("unter" if v < 1.95 else "nahe")
            txt += f" – {rel} dem EZB-Inflationsziel von 2 %"
        sec.fact(txt, [macro_source(sd, _ref(s))], payload={"series_id": sid, "value": v, "previous": prev})
        sec.usable += 1
        if sid.startswith("ECB:") and short in ("Inflation Euroraum", "Wachstum Euroraum", "Inflation Deutschland"):
            parts.append(f"{short} {num_de(v, 1)} %")
    dfr = policy_rate(db, "ECB:FM/B.U2.EUR.4F.KR.DFR.LEV", now.date())
    if hicp and dfr:
        sdh, sh = hicp
        real = dfr["value"] - sh["latest"]["value"]
        sec.fact(f"Realer Einlagesatz (gültiger Einlagesatz {num_de(dfr['value'])} % minus Inflation Euroraum "
                 f"{num_de(sh['latest']['value'], 1)} %): {pp_de(real)}",
                 [macro_source(dfr["sd"], dfr["date"]), macro_source(sdh, _ref(sh))], derived=True,
                 payload={"real_rate": real})
    if parts:
        sec.summarize("; ".join(parts) + ".")
    return sec


# --------------------------------------------------------------------------- Devisen
def build_fx(db: Session, now: datetime) -> Section:
    sec = Section("devisen")
    sid = "ECB:EXR/D.USD.EUR.SP00.A"
    got = _summary(db, sid)
    if got:
        sd, s = got
        v = s["latest"]["value"]
        txt = f"EUR/USD (EZB-Referenzkurs) {num_de(v, 4)} am {date_de(_ref(s))}"
        prev = (s.get("previous") or {}).get("value")
        if prev:
            txt += f" ({pct_de((v / prev - 1) * 100)} ggü. Vortag"
            m = _value_before(db, sid, 30)
            txt += f", {pct_de((v / m[1] - 1) * 100)} ggü. {date_de(m[0])})" if m and m[1] else ")"
        sec.fact(txt, [macro_source(sd, _ref(s))], payload={"series_id": sid, "value": v})
        sec.summarize(f"Euro bei {num_de(v, 4)} US-Dollar (EZB-Referenzkurs).")
        sec.usable += 1
    else:
        sec.missing.append("EUR/USD-Referenzkurs der EZB: keine Daten")
    rows = [r for r in asset_list(db, ["fx"], now, spark_days=0)["items"]
            if _usable_row(r) and r.get("change_pct") is not None]
    if len(rows) >= 2:
        big = max(rows, key=lambda r: abs(r["change_pct"]))
        sec.fact(f"Größte Bewegung unter {len(rows)} Währungspaaren: {big['name']} {pct_de(big['change_pct'])}",
                 [quote_source(big)], payload={"instrument_id": big["instrument_id"]})
        sec.usable += 1
    return sec


# --------------------------------------------------------------------------- Rohstoffe
COMMODITY_SPOT = (("FRED:DCOILBRENTEU", "Öl Brent"), ("FRED:DCOILWTICO", "Öl WTI"), ("FRED:DHHNGSP", "Erdgas Henry Hub"))


def build_commodities(db: Session, now: datetime) -> Section:
    """Spotpreise der U.S. Energy Information Administration (gemeinfrei) und – falls lizenzierte Kurse
    vorliegen – die größte Bewegung unter den Rohstoff-Futures."""
    sec = Section("rohstoffe")
    parts = []
    for sid, short in COMMODITY_SPOT:
        got = _summary(db, sid)
        if got is None:
            sec.missing.append(f"{short} (Spotpreis EIA): keine Daten")
            continue
        sd, s = got
        v = s["latest"]["value"]
        unit = sd.unit
        txt = f"{sd.name}: {num_de(v)} {unit} am {date_de(_ref(s))}"
        prev = (s.get("previous") or {}).get("value")
        bits = []
        if prev:
            bits.append(f"{pct_de((v / prev - 1) * 100)} ggü. Vortag")
        m = _value_before(db, sid, 30)
        if m and m[1]:
            bits.append(f"{pct_de((v / m[1] - 1) * 100)} ggü. {date_de(m[0])}")
        if bits:
            txt += f" ({', '.join(bits)})"
        if _stale(s):
            sec.missing.append(f"{short}: letzter Spotpreis vom {date_de(_ref(s))} (die EIA veröffentlicht mit "
                               f"einigen Tagen Verzug)")
        sec.fact(txt, [macro_source(sd, _ref(s))], payload={"series_id": sid, "value": v})
        sec.usable += 1
        if sid != "FRED:DCOILWTICO":
            parts.append(f"{short} {num_de(v)} {unit}")
    rows = [r for r in asset_list(db, ["commodity"], now, spark_days=0)["items"]
            if _usable_row(r) and r.get("change_pct") is not None]
    if len(rows) >= 2:
        big = max(rows, key=lambda r: abs(r["change_pct"]))
        sec.fact(f"Größte Bewegung unter {len(rows)} Rohstoff-Futures: {big['name']} {pct_de(big['change_pct'])}",
                 [quote_source(big)], payload={"instrument_id": big["instrument_id"]})
    if parts:
        sec.summarize("Spotpreise (EIA): " + "; ".join(parts) + ".")
    return sec


# --------------------------------------------------------------------------- Krypto
def build_crypto(db: Session, now: datetime) -> Section:
    sec = Section("krypto")
    g = crypto_global(db)
    if g.get("source") == "anbieter" and g.get("total_market_cap"):
        src = {"kind": "quote", "provider": g.get("provider") or "coingecko", "license": g.get("license"),
               "as_of": g.get("as_of"), "label": "Krypto-Gesamtmarkt", "ref": "crypto:global",
               "url": provider_info.homepage(g.get("provider") or "coingecko")}
        txt = f"Krypto-Marktkapitalisierung gesamt {num_de(g['total_market_cap'] / 1e12, 2)} Bio. {g.get('currency') or ''}".strip()
        if g.get("market_cap_change_pct_24h") is not None:
            txt += f" ({pct_de(g['market_cap_change_pct_24h'])} in 24 Std.)"
        sec.fact(txt, [src], payload={"total_market_cap": g["total_market_cap"]})
        dom = g.get("dominance") or []
        if dom:
            sec.fact("Marktanteile: " + ", ".join(f"{d['ticker']} {num_de(d['share_pct'], 1)} %" for d in dom[:2]),
                     [src], payload={"dominance": dom[:2]})
        sec.usable += 1
    rows = [r for r in asset_list(db, ["crypto"], now, spark_days=0)["items"]
            if _usable_row(r) and r.get("change_pct") is not None][:2]
    for r in rows:
        sec.fact(f"{r['name']} {num_de(r['price'])} {r.get('currency') or ''} ({pct_de(r['change_pct'])})".replace("  ", " "),
                 [quote_source(r)], payload={"instrument_id": r["instrument_id"]})
        sec.usable += 1
    if not sec.facts:
        sec.missing.append("Krypto: keine aktuellen Daten")
    elif rows:
        sec.summarize(", ".join(f"{r['name']} {pct_de(r['change_pct'])}" for r in rows) + ".",
                      [quote_source(r) for r in rows])
    return sec


# --------------------------------------------------------------------------- Nachrichten
def build_news(db: Session, now: datetime, hours: int = 24) -> Section:
    sec = Section("nachrichten")
    since = now - timedelta(hours=hours)
    ts = News.published_at
    rows = list(db.scalars(select(News).where((ts >= since) | ((ts.is_(None)) & (News.received_at >= since)))
                           .order_by(News.relevance.desc().nulls_last(), News.id.desc()).limit(400)))
    rows = [n for n in rows if not (n.relevance_factors or {}).get("injection_verdacht")]
    if not rows:
        sec.missing.append(f"Nachrichten: keine Meldungen in den letzten {hours} Stunden")
        return sec
    sec.usable = 1
    outlets = Counter(n.source for n in rows if n.source)
    topics = Counter(t for n in rows for t in (n.topics or []))
    txt = f"{len(rows)} Meldungen aus {len(outlets)} Quellen in den letzten {hours} Stunden"
    if topics:
        txt += "; häufigste Themen: " + ", ".join(f"{t} ({c})" for t, c in topics.most_common(3))
    top = rows[:3]
    sec.fact(txt, [news_source(n) for n in top], derived=True, payload={"count": len(rows), "outlets": len(outlets)})
    for n in top:
        when = n.published_at or n.received_at
        sec.fact(f"„{(n.title or '').strip()[:180]}“ – {n.source or 'Quelle unbekannt'}"
                 + (f", {when.strftime('%d.%m. %H:%M')} UTC" if when else ""), [news_source(n)], kind="meldung",
                 payload={"news_id": n.id})
    sec.summarize(txt + ".", [news_source(n) for n in top])
    return sec


BUILDERS = {"aktien": build_stocks, "etf": build_etfs, "zinsen": build_rates, "konjunktur": build_economy,
            "devisen": build_fx, "rohstoffe": build_commodities, "krypto": build_crypto, "nachrichten": build_news}
