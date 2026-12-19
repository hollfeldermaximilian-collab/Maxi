"""Validierung und Auswertung von Screener-Definitionen (kein SQL, nur Whitelist)."""
from __future__ import annotations

from typing import Any

from .fields import FIELDS

MAX_FILTERS = 20
OP_TEXT = {"<": "<", "<=": "≤", ">": ">", ">=": "≥", "=": "=", "!=": "≠", "between": "zwischen", "in": "in",
           "contains": "enthält"}


class FilterError(ValueError):
    def __init__(self, problems: list[str]):
        super().__init__("; ".join(problems))
        self.problems = problems


def _is_num(v: Any) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool) and v == v and abs(v) != float("inf")


def validate_definition(defn: dict | None) -> dict:
    """Normalisiert {"universe": {...}, "filters": [...], "sort": {...}, "columns": [...]}."""
    problems: list[str] = []
    defn = defn or {}
    if not isinstance(defn, dict):
        raise FilterError(["Definition muss ein Objekt sein"])
    unknown = set(defn) - {"universe", "filters", "sort", "columns"}
    if unknown:
        problems.append(f"Unbekannte Felder in der Definition: {sorted(unknown)}")
    uni_in = defn.get("universe") or {}
    if not isinstance(uni_in, dict):
        problems.append("universe muss ein Objekt sein")
        uni_in = {}
    universe = {"membership": uni_in.get("membership"), "asset_class": uni_in.get("asset_class")}
    if universe["membership"] is not None and universe["membership"] not in FIELDS["membership"].options:
        problems.append(f"Unbekannter Index {universe['membership']!r}")
    if universe["asset_class"] is not None and universe["asset_class"] not in FIELDS["asset_class"].options:
        problems.append(f"Unbekannte Anlageklasse {universe['asset_class']!r}")
    filters = []
    raw = defn.get("filters") or []
    if not isinstance(raw, list):
        problems.append("filters muss eine Liste sein")
        raw = []
    if len(raw) > MAX_FILTERS:
        problems.append(f"Höchstens {MAX_FILTERS} Filter")
        raw = raw[:MAX_FILTERS]
    for i, f in enumerate(raw):
        where = f"Filter {i + 1}"
        if not isinstance(f, dict):
            problems.append(f"{where}: ungültig")
            continue
        key, op, val = f.get("field"), f.get("op"), f.get("value")
        fld = FIELDS.get(key) if isinstance(key, str) else None
        if fld is None:
            problems.append(f"{where}: unbekanntes Feld {key!r}")
            continue
        if op not in fld.ops:
            problems.append(f"{where}: Operator {op!r} für {fld.label} nicht erlaubt (erlaubt: {', '.join(fld.ops)})")
            continue
        if fld.type == "number":
            if op == "between":
                if not (isinstance(val, list) and len(val) == 2 and all(_is_num(v) for v in val)):
                    problems.append(f"{where}: 'zwischen' braucht zwei Zahlen")
                    continue
                lo, hi = sorted(float(v) for v in val)
                val = [lo, hi]
            elif not _is_num(val):
                problems.append(f"{where}: {fld.label} braucht eine Zahl")
                continue
            else:
                val = float(val)
        elif op == "in":
            if not (isinstance(val, list) and val and all(isinstance(v, str) for v in val)) or len(val) > 50:
                problems.append(f"{where}: Liste von Texten erwartet")
                continue
            if fld.options and any(v not in fld.options for v in val):
                problems.append(f"{where}: unbekannter Wert für {fld.label}")
                continue
        else:
            if not isinstance(val, str) or not val.strip() or len(val) > 100:
                problems.append(f"{where}: Text erwartet (max. 100 Zeichen)")
                continue
            val = val.strip()
            if fld.options and op in ("=", "!=") and val not in fld.options:
                problems.append(f"{where}: unbekannter Wert {val!r} für {fld.label}")
                continue
            if fld.key == "membership" and op == "contains" and val not in fld.options:
                problems.append(f"{where}: unbekannter Index {val!r}")
                continue
        filters.append({"field": fld.key, "op": op, "value": val})
    sort = defn.get("sort")
    if sort:
        if not isinstance(sort, dict) or sort.get("field") not in FIELDS or sort.get("dir", "desc") not in ("asc", "desc"):
            problems.append("sort: Feld unbekannt oder Richtung ungültig")
            sort = None
        else:
            sort = {"field": sort["field"], "dir": sort.get("dir", "desc")}
    columns = defn.get("columns") or []
    if not isinstance(columns, list) or any(c not in FIELDS for c in columns) or len(columns) > 20:
        problems.append("columns: unbekannte Felder")
        columns = []
    if problems:
        raise FilterError(problems)
    return {"universe": universe, "filters": filters, "sort": sort, "columns": list(dict.fromkeys(columns))}


def _fmt(v: Any, unit: str | None) -> str:
    if isinstance(v, list):
        return " und ".join(_fmt(x, unit) for x in v) if len(v) == 2 and _is_num(v[0]) else ", ".join(map(str, v))
    if _is_num(v):
        av = abs(v)
        if unit == "EUR" and av >= 1e9:
            s = f"{v / 1e9:g} Mrd. €"
        elif unit == "EUR" and av >= 1e6:
            s = f"{v / 1e6:g} Mio. €"
        else:
            s = f"{v:g}" + (" %" if unit == "pct" else (" €" if unit == "EUR" else ""))
        return s.replace(".", ",")
    return str(v)


def describe_filter(f: dict) -> str:
    fld = FIELDS[f["field"]]
    return f"{fld.label} {OP_TEXT[f['op']]} {_fmt(f['value'], fld.unit)}"


def describe(defn: dict) -> list[str]:
    out = []
    uni = defn.get("universe") or {}
    if uni.get("membership"):
        out.append(f"Universum: {uni['membership']}")
    if uni.get("asset_class"):
        out.append(f"Anlageklasse: {uni['asset_class']}")
    out += [describe_filter(f) for f in defn.get("filters", [])]
    if defn.get("sort"):
        out.append(f"Sortierung: {FIELDS[defn['sort']['field']].label} "
                   f"{'absteigend' if defn['sort']['dir'] == 'desc' else 'aufsteigend'}")
    return out


def matches(f: dict, value: Any) -> bool:
    """Wertet einen Filter aus. Fehlender Wert -> False (nie neutral ersetzt)."""
    if value is None:
        return False
    op, target = f["op"], f["value"]
    if isinstance(value, list):  # z. B. memberships
        if op == "contains":
            return target in value
        if op == "in":
            return any(v in value for v in target)
        return False
    if op == "between":
        return target[0] <= value <= target[1]
    if op == "in":
        return value in target
    if op == "contains":
        return str(target).lower() in str(value).lower()
    if op == "=":
        return value == target if not isinstance(value, str) else value.lower() == str(target).lower()
    if op == "!=":
        return value != target if not isinstance(value, str) else value.lower() != str(target).lower()
    if not _is_num(value):
        return False
    return {"<": value < target, "<=": value <= target, ">": value > target, ">=": value >= target}[op]
