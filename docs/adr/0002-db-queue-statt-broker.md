# ADR 0002 – Persistente Job-Queue in der Datenbank statt Message-Broker

* Status: angenommen
* Datum: 2026-12-19

## Kontext
Hintergrundarbeit (Datenabrufe, Rankings, KI-Analysen, Alerts, Wartung) muss unabhängig vom
Browser laufen, darf bei Neustarts nicht verloren gehen, soll idempotent sein und Wiederholungen,
Dead-Letter und Budgets kennen (Kap. 05/17). Ein Single-User-System hat geringe Last.

## Entscheidung
* Tabelle `jobs` als Queue (`mi.jobs.enqueue`, eindeutiger `idem_key`), Worker-Prozess
  `python -m mi_worker` mit Scheduler (APScheduler-Cron-Ausdrücke, Intervalle, Börsenzeiten).
* Claim: PostgreSQL `SELECT … FOR UPDATE SKIP LOCKED`; SQLite atomares
  `UPDATE … WHERE id=? AND status='queued'`.
* Jeder Fälligkeits-Slot erzeugt genau einen Job (`name@slot`); nach Ausfall höchstens ein Nachhol-Lauf.
* Heartbeats, Soft-Timeouts, Übernahme verwaister Jobs nach 90 s, exponentielles Backoff mit
  Jitter, Dead-Letter + System-Alert, Circuit Breaker je Anbieter, Budgetprüfung je Kostenkategorie.
* Redis ist optional und dient nur der Verteilung von Live-Ereignissen (siehe ADR 0003).

## Konsequenzen
* + Keine zusätzliche Infrastruktur, Jobstatus transaktional mit Fachdaten (Ergebnis und Status
  werden in derselben Transaktion festgeschrieben), einfache Sicherung (ein Dump).
* + Admin-Oberfläche kann Jobs direkt abfragen, wiederholen und manuell starten.
* − Durchsatz begrenzt (für einen Nutzer ausreichend); Polling-Latenz ~1 s.
* − Bei SQLite serialisieren Schreibsperren Heartbeats und Jobs – im Betrieb deshalb PostgreSQL.
