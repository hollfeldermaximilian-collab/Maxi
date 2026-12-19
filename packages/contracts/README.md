# packages/contracts

Maschinenlesbarer Vertrag zwischen API und Web-Oberfläche.

| Datei | Inhalt |
|---|---|
| `openapi.json` | OpenAPI-Schema der versionierten API (`/v1/...`), erzeugt aus FastAPI |
| `api.d.ts` | TypeScript-Typen, erzeugt mit `openapi-typescript` aus `openapi.json` |

Beide Dateien werden nicht von Hand bearbeitet. Nach Änderungen an Routen oder Antwortmodellen:

```bash
make contracts        # = python scripts/export_openapi.py && (cd apps/web && npm run contracts)
```

Die CI prüft mit `python scripts/export_openapi.py --check`, dass `openapi.json` zum Code passt.
Die interaktive Dokumentation liefert die laufende API unter `/api/v1/docs` (nur mit gültiger Sitzung
erreichbar, siehe `docs/API.md`).
