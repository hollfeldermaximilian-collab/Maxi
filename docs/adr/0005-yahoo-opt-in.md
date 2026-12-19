# ADR 0005 – Inoffizielle Yahoo-Endpunkte nur als Opt-in

* Status: angenommen
* Datum: 2026-12-19

## Kontext
Kostenlose, breite Kursdaten (Indizes, ETFs, Rohstoffe, Devisen) sind über offizielle, lizenzierte
APIs nur begrenzt verfügbar. Yahoos öffentliche Chart-Endpunkte sind erreichbar, aber nicht
lizenziert und können sich jederzeit ändern.

## Entscheidung
* Yahoo ist **standardmäßig aus** (`ENABLE_YAHOO_PUBLIC=false`) und wird nur auf ausdrücklichen
  Wunsch für private Nutzung eingeschaltet.
* Nur die öffentlichen Chart-Endpunkte; **keine** Crumb- oder Cookie-geschützten Endpunkte,
  kein Umgehen von Schutzmaßnahmen.
* Daten aus Yahoo tragen `license="unofficial"` und werden in der Oberfläche so gekennzeichnet;
  lizenzierte Anbieter haben in der Quellenreihenfolge Vorrang.
* Fällt Yahoo aus, öffnet der Circuit Breaker; es werden keine Ersatzwerte erfunden.

## Konsequenzen
* + Ohne Kosten sinnvolle Abdeckung für den privaten Gebrauch möglich.
* − Keine Gewähr für Verfügbarkeit/Richtigkeit; nicht für Weitergabe/Veröffentlichung geeignet.
