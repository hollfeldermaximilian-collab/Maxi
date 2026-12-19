# malinpaulainvestieren – Entwickler- und Betriebsbefehle.  `make help` listet alles.
SHELL := /bin/bash
PY    ?= .venv/bin/python
WEB   := apps/web
COMPOSE := docker compose -f infra/docker-compose.yml --env-file .env
LOCK  := flock /tmp/mi-heavy.lock

.DEFAULT_GOAL := help
.PHONY: help venv dev dev-api dev-worker dev-web owner test test-unit test-integration lint typecheck \
        migrate migration migration-check contracts backup restore-test e2e up down logs ps

help: ## Diese Übersicht
	@grep -hE '^[a-zA-Z_-]+:.*## ' $(MAKEFILE_LIST) | awk -F':.*## ' '{printf "  %-18s %s\n", $$1, $$2}'

venv: ## Python-Umgebung (.venv) und Web-Abhängigkeiten installieren
	python3 -m venv .venv && .venv/bin/pip install -e ".[dev]"
	cd $(WEB) && npm ci

dev: ## API (8000), Worker und Web (3000) lokal starten (SQLite; Strg+C beendet alles)
	@trap 'kill 0' INT TERM EXIT; \
	APP_ENV=development LOG_FORMAT=text $(PY) -m uvicorn mi_api.main:app --reload --port 8000 & \
	APP_ENV=development LOG_FORMAT=text $(PY) -m mi_worker & \
	(cd $(WEB) && API_INTERNAL_URL=http://127.0.0.1:8000 npm run dev) & \
	wait

dev-api: ## nur API
	APP_ENV=development LOG_FORMAT=text $(PY) -m uvicorn mi_api.main:app --reload --port 8000

dev-worker: ## nur Worker/Scheduler
	APP_ENV=development LOG_FORMAT=text $(PY) -m mi_worker

dev-web: ## nur Web
	cd $(WEB) && API_INTERNAL_URL=http://127.0.0.1:8000 npm run dev

owner: ## Owner-Konto anlegen (fragt das Passwort ab): make owner OWNER=name
	$(PY) -m mi_api.cli create-owner --username $(or $(OWNER),owner)

test: ## Python-Tests (Unit + Integration) und Web-Unit-Tests
	$(LOCK) $(PY) -m pytest tests/unit tests/integration
	cd $(WEB) && npm test

test-unit: ## nur Python-Unit-Tests
	$(LOCK) $(PY) -m pytest tests/unit

test-integration: ## nur Python-Integrationstests
	$(LOCK) $(PY) -m pytest tests/integration

lint: ## ruff + eslint
	$(PY) -m ruff check packages services tests migrations
	cd $(WEB) && $(LOCK) npm run lint

typecheck: ## mypy (informativ) + tsc
	-$(PY) -m mypy packages/core/mi services/api/mi_api services/worker/mi_worker
	cd $(WEB) && $(LOCK) npm run typecheck

migrate: ## Datenbank auf den neuesten Stand bringen (alembic upgrade head)
	$(PY) -m alembic upgrade head

migration: ## neue Migration erzeugen: make migration m="beschreibung"
	$(PY) -m alembic revision --autogenerate -m "$(m)"

migration-check: ## upgrade head → downgrade base → upgrade head gegen DATABASE_URL
	PATH="$(abspath .venv/bin):$$PATH" bash scripts/migration_check.sh

contracts: ## OpenAPI-Schema und TypeScript-Typen nach packages/contracts schreiben
	$(PY) scripts/export_openapi.py
	cd $(WEB) && npm run contracts

backup: ## verschlüsselte Sicherung (Docker: im backup-Container, sonst lokal; BACKUP_PASSPHRASE nötig)
	@if [ -n "$$($(COMPOSE) ps -q backup 2>/dev/null)" ]; then $(COMPOSE) exec backup backup.sh; \
	else bash scripts/backup.sh; fi

restore-test: ## letzte Sicherung in eine temporäre DB wiederherstellen und prüfen
	@if [ -n "$$($(COMPOSE) ps -q backup 2>/dev/null)" ]; then $(COMPOSE) exec backup restore_test.sh latest; \
	else bash scripts/restore_test.sh latest; fi

e2e: ## Playwright-E2E gegen laufende Instanz (PLAYWRIGHT_BASE_URL, Standard :3000)
	cd $(WEB) && npm run e2e

up: ## Docker-Betrieb starten (baut Images)
	$(COMPOSE) up -d --build

down: ## Docker-Betrieb stoppen (Volumes bleiben erhalten)
	$(COMPOSE) down

logs: ## Logs aller Dienste verfolgen
	$(COMPOSE) logs -f --tail=100

ps: ## Status der Dienste
	$(COMPOSE) ps
