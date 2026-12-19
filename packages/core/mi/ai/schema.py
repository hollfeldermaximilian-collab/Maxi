"""Minimaler JSON-Schema-Validator (Teilmenge, ausreichend für strukturierte LLM-Ausgaben).

Unterstützt: type (auch Listen), properties, required, additionalProperties (bool),
items, enum, const, minimum/maximum, minLength/maxLength, minItems/maxItems, anyOf.
"""
from __future__ import annotations

from typing import Any

_TYPES = {
    "object": dict,
    "array": list,
    "string": str,
    "boolean": bool,
    "null": type(None),
}


def _is_type(value: Any, t: str) -> bool:
    if t == "integer":
        return isinstance(value, int) and not isinstance(value, bool)
    if t == "number":
        return isinstance(value, (int, float)) and not isinstance(value, bool)
    py = _TYPES.get(t)
    return isinstance(value, py) if py else True


def validate(value: Any, schema: dict, path: str = "$") -> list[str]:
    """Gibt eine Liste von Fehlermeldungen zurück (leer = gültig)."""
    errors: list[str] = []
    if "anyOf" in schema:
        if all(validate(value, sub, path) for sub in schema["anyOf"]):
            errors.append(f"{path}: passt zu keiner Alternative")
        return errors
    t = schema.get("type")
    if t is not None:
        types = t if isinstance(t, list) else [t]
        if not any(_is_type(value, x) for x in types):
            return [f"{path}: Typ {type(value).__name__} statt {t}"]
    if "const" in schema and value != schema["const"]:
        errors.append(f"{path}: erwartet {schema['const']!r}")
    if "enum" in schema and value not in schema["enum"]:
        errors.append(f"{path}: {value!r} nicht erlaubt")
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        if "minimum" in schema and value < schema["minimum"]:
            errors.append(f"{path}: kleiner als {schema['minimum']}")
        if "maximum" in schema and value > schema["maximum"]:
            errors.append(f"{path}: größer als {schema['maximum']}")
    if isinstance(value, str):
        if "minLength" in schema and len(value) < schema["minLength"]:
            errors.append(f"{path}: zu kurz")
        if "maxLength" in schema and len(value) > schema["maxLength"]:
            errors.append(f"{path}: zu lang")
    if isinstance(value, list):
        if "minItems" in schema and len(value) < schema["minItems"]:
            errors.append(f"{path}: zu wenige Einträge")
        if "maxItems" in schema and len(value) > schema["maxItems"]:
            errors.append(f"{path}: zu viele Einträge")
        if "items" in schema:
            for i, item in enumerate(value):
                errors.extend(validate(item, schema["items"], f"{path}[{i}]"))
    if isinstance(value, dict):
        props = schema.get("properties", {})
        for req in schema.get("required", []):
            if req not in value:
                errors.append(f"{path}.{req}: fehlt")
        if schema.get("additionalProperties") is False:
            for k in value:
                if k not in props:
                    errors.append(f"{path}.{k}: nicht erlaubt")
        for k, sub in props.items():
            if k in value:
                errors.extend(validate(value[k], sub, f"{path}.{k}"))
    return errors
