"""Schreibt das OpenAPI-Schema der API nach packages/contracts/openapi.json.

    python scripts/export_openapi.py          # schreiben
    python scripts/export_openapi.py --check  # nur prüfen (CI): Exit 1, wenn die Datei veraltet ist
"""
from __future__ import annotations

import json
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "packages" / "contracts" / "openapi.json"


def build() -> str:
    os.environ.setdefault("APP_ENV", "test")
    os.environ.setdefault("SECRET_KEY", "nur-fuer-schema-export-0123456789abcdef")
    os.environ.setdefault("DATA_DIR", str(ROOT / "data" / "schema-export"))
    from mi_api.main import create_app

    app = create_app()
    schema = app.openapi()
    return json.dumps(schema, ensure_ascii=False, indent=2, sort_keys=True) + "\n"


def main() -> int:
    text = build()
    if "--check" in sys.argv:
        if not OUT.exists() or OUT.read_text() != text:
            print("packages/contracts/openapi.json ist veraltet – `make contracts` ausführen.", file=sys.stderr)
            return 1
        print("OpenAPI-Schema aktuell.")
        return 0
    OUT.write_text(text)
    paths = json.loads(text)["paths"]
    print(f"{OUT.relative_to(ROOT)}: {len(paths)} Pfade")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
