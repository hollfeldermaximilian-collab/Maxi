# ADR 0004 – Single-User-Betrieb ohne Registrierung, nur privat erreichbar

* Status: angenommen
* Datum: 2026-12-19

## Kontext
Die Plattform ist ausdrücklich „erstmal eine Webseite nur für mich, also nicht öffentlich zugänglich“.
Sie verwaltet API-Schlüssel und Portfoliodaten.

## Entscheidung
* Keine öffentliche Registrierung. Das Owner-Konto wird per CLI angelegt
  (`python -m mi_api.cli create-owner`); 2FA (TOTP) mit Wiederherstellungscodes.
* Rollen (`owner`/`admin`) nur für Berechtigungsprüfungen, keine Mandantentrennung;
  keine Teilen-Funktionen.
* Zugriff nur über VPN/private Adresse: Caddy bindet an `MI_BIND_ADDRESS`, lässt nur
  `MI_ALLOWED_CIDRS` zu, setzt `X-Robots-Tag: noindex`; DB/Redis ohne veröffentlichte Ports.
* Jede API-Route verlangt eine Sitzung, außer Login und `GET /v1/system/health` (ohne sensible Inhalte).
* Geheimnisse nur serverseitig (Umgebung/verschlüsselter Settings-Store), Redaktion in Logs.

## Konsequenzen
* + Kleine Angriffsfläche, kein Benutzer-Management, keine DSGVO-Prozesse für Dritte.
* − Für Mehrbenutzerbetrieb wären Mandantentrennung und Registrierung nachzurüsten.
