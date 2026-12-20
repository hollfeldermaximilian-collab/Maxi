# strivon-api

Server-Dienst für STRIVON-Konten (läuft hinter Caddy unter `/konto/*`). Einrichtung und API: `docs/STRIVON.md`.

Tests (brauchen die PostgreSQL-16-Programme, Standard `/usr/lib/postgresql/16/bin`, sonst `PGBIN=…`):

```sh
python -m venv .venv && .venv/bin/pip install -r requirements.txt -r requirements-dev.txt
.venv/bin/python -m pytest tests
```
