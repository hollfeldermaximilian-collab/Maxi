# ADR 0003 – Server-Sent Events statt WebSocket für Live-Aktualisierungen

* Status: angenommen
* Datum: 2026-12-19

## Kontext
Die Oberfläche braucht Live-Updates (Kurse, Jobstatus, Alerts, Systemmeldungen). Datenfluss ist
fast ausschließlich Server → Browser; Befehle laufen über normale, CSRF-geschützte REST-Aufrufe.

## Entscheidung
* Ein SSE-Endpunkt (`/v1/stream`), gespeist aus `mi.bus` (Tabelle `stream_events`, optional Redis
  Pub/Sub). Kanäle u. a. `jobs`, `system`, `alerts`, `quotes`.
* Reconnect über die letzte Sequenznummer (`since`/`Last-Event-ID`); Ereignisse werden 6 h gehalten und vom Worker-Job
  `ops.prune_stream` aufgeräumt.
* Caddy leitet `/api/*` mit `flush_interval -1` weiter; keine Kompression auf API-Antworten.

## Konsequenzen
* + Funktioniert über normales HTTP/2 hinter dem Reverse Proxy, Cookie-Auth wie alle Routen,
  automatischer Reconnect im Browser, kein eigenes Protokoll.
* − Kein Rückkanal (nicht benötigt); Verbindungsanzahl pro Browser begrenzt (HTTP/2 entschärft das).
