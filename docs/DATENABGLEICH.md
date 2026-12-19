# Datenabgleich mit dem Markt

Dieses Dokument beschreibt, wie malinpaulainvestieren die eigenen Daten mit unabhängigen Quellen abgleicht (Job
`data.reconcile`). Es hält außerdem das Ergebnis des Abgleichs mit **echten Marktdaten** vor dem Online-Gang fest.
Alle Zahlen stammen aus diesem Lauf und lassen sich mit den genannten Quellen nachprüfen. Es gibt keine
geschätzten oder erfundenen Werte.

## 1. Zeitpunkt und Umgebung

| | |
|---|---|
| Lauf | Samstag, 19.12.2026, etwa 13:10–13:45 UTC. Alle Börsen waren geschlossen; die Daten sind die Schlusskurse vom Freitag, 18.12.2026. |
| Datenbank | eigene Scratch-SQLite-DB, `DEMO_MODE=false`, `providers.yahoo_public` an |
| Erreichbare Quellen | `query1.finance.yahoo.com` (nur öffentliche Chart-/Spark-/Suche-Endpunkte, **kein** Crumb), `api.coingecko.com` (öffentliche API), `data-api.ecb.europa.eu`, `fred.stlouisfed.org` (fredgraph-CSV ohne Schlüssel) |
| Echte Jobs | `data.daily_bars`, `data.corporate_actions`, `data.quotes_core`, `data.quotes_universe`, `data.crypto`, `data.fx_reference`, `data.quality_check`, `macro.ingest`, danach `data.reconcile` |

## 2. Universum (41 Instrumente und Leitzinsen)

| Gruppe | Instrumente |
|---|---|
| DAX-Schwergewichte | SAP.DE, SIE.DE, ALV.DE, DTE.DE, MBG.DE, BAS.DE, RHM.DE |
| US-Schwergewichte | AAPL, MSFT, NVDA, AMZN, GOOGL, JPM, BRK-B |
| London (Kurse in Pence) | VOD.L, SHEL.L |
| Indizes | ^GDAXI (DAX), ^GSPC (S&P 500), ^IXIC, ^NDX (Nasdaq), ^DJI, ^STOXX50E (Euro Stoxx 50), ^FTSE, ^N225 |
| ETFs | SPY, QQQ, EUNL.DE, EXS1.DE, GLD |
| Devisen | EURUSD, USDJPY, GBPUSD, EURGBP, EURCHF |
| Rohstoffe | GC=F (Gold), CL=F (WTI), BZ=F (Brent) |
| Renditen | ^TNX (US 10 J.), ^IRX (US 13 Wochen) |
| Krypto | BTC-EUR, ETH-EUR (CoinGecko) |
| Leitzinsen | EZB-Einlagesatz und Hauptrefinanzierungssatz, Fed-Leitzins-Obergrenze (FRED DFEDTARU) |

## 3. Methode

### 3.1 Quellen-Kreuzvergleich (zwei unabhängige Quellen)

| Prüfung | Quelle A | Quelle B | Zeitgleichheit |
|---|---|---|---|
| `quelle_rendite_fred` | Tagesschluss ^TNX/^IRX (Yahoo) | FRED DGS10/DTB3 | gleiche Handelstage, letzte 5 gemeinsamen Tage |
| `quelle_index_fred` | Tagesschluss ^GSPC/^IXIC/^DJI/^VIX | FRED SP500/NASDAQCOM/DJIA/VIXCLS | wie oben |
| `quelle_rohstoff_fred` | Tagesschluss CL=F/BZ=F (Front-Month-Future) | FRED DCOILWTICO/DCOILBRENTEU (Spot) | wie oben; Basis Future/Spot erwartet, daher weite Schwelle |
| `quelle_devisen_ezb` | Yahoo-15-min-Kerze, die das Fixing enthält | EZB-Referenzkurs (14:15 MEZ = 13:15 UTC), Kreuzkurse aus EURxxx | Fixing-Zeitpunkt |
| `quelle_krypto` | CoinGecko (gespeicherter Kurs) | Yahoo Spark (5 min) | höchstens 15 min Abstand, nächster Intraday-Punkt |
| `quelle_anbieter` | Kursanbieter A | Kursanbieter B | sobald zwei Schlüssel aktiv sind |

### 3.2 Interne Konsistenz (unabhängig neu berechnet)

- **Kurs vs. Schluss:** letzter Kurs = Schluss der Tageskerze desselben Handelstags. Geprüft wird das nur bei geschlossenem Markt.
- **Veränderung:** Veränderung und Veränderung % neu aus Kurs und Referenzschluss berechnet.
- **Referenzschluss:** Referenzschluss = Schluss des vorherigen Handelstags. Eine Dividende am Ex-Tag wird erkannt, ebenso ein Futures-Rollover.
- **Kennzahlen:** Marktkapitalisierung = Kurs × Aktienzahl; KGV, KBV und Dividendenrendite werden aus Rohwerten neu berechnet.
- **Währung und Einheit:** GBp/GBX/ILA dürfen nicht als Instrumentwährung geführt sein. Ein Kurs-zu-Schluss-Verhältnis von etwa 100 deutet auf Pence statt Pfund. Geprüft werden auch Einheitensprünge.
- **Bereinigung:** Ein Split erzeugt einen Kurssprung ≈ 1/Faktor. Bei einer Dividende muss der Faktor `adj/close` = 1 − Dividende/Vortagesschluss sein.
- **Kerzen:** Lücken, Doppel, Kerzen an Nicht-Handelstagen, fehlender letzter Handelstag (laut Börsenkalender).
- **Zeit:** Kurszeit in der Zukunft, Empfangszeit vor Kurszeit, Zuordnung zum Handelstag (Devisentag endet 22:00 UTC).

### 3.3 Schwellen (Warnung, Fehler)

| Prüfung | Aktie/ETF | Index | Devisen | Krypto | Rohstoff | Zins/Vola |
|---|---|---|---|---|---|---|
| Kurs vs. Schluss | 0,1 % / 1 % | 0,05 % / 0,5 % | 0,05 % / 0,5 % | – | 0,5 % / 2 % | 0,5 % / 3 % |
| Referenzschluss | 0,1 % / 1 % | 0,05 % / 0,5 % | 0,3 % / 1 % | – | 0,5 % / 2 % | 0,5 % / 3 % |
| Quellenvergleich | 0,2 % / 1 % | 0,05 % / 0,5 % | 0,1 % / 0,5 % | 0,5 % / 2 % | 3 % / 10 % | 0,5 % / 3 % (Vola) |

Weitere Schwellen:

- Renditen werden absolut verglichen: 0,05 / 0,25 Prozentpunkte.
- Veränderung %: 0,01 / 0,05 Prozentpunkte.
- Marktkapitalisierung: 0,5 % / 5 %.
- Kennzahlen: 0,5 % / 2 %.
- Dividendenfaktor: 0,2 % / 1 %.

Alle Schwellen lassen sich über `data.reconcile_thresholds` überschreiben.

### 3.4 Ablauf im Betrieb

- `data.reconcile` läuft stündlich (Einstellung `reconcile`), `data.reconcile_close` nach Börsenschluss (17:40 und 22:40 Uhr Europe/Berlin, Mo–Fr).
- Ergebnisse stehen in den Tabellen `reconcile_runs` und `reconcile_findings` (Migration `0003`) und werden 30 Tage aufbewahrt.
- Sichtbar sind sie unter **Admin › Datenabgleich** (`GET /v1/admin/reconcile`, nur lesend).
- Bei Warnungen oder Fehlern wird eine Benachrichtigung ausgelöst (Kategorie `daten`, `dedupe_key=data_reconcile`).
- Ein manueller Lauf ist nur per Kommandozeile möglich: `python -m mi_api.ops_cli reconcile`.
- Ist eine Quelle nicht erreichbar, wird die Prüfung mit Grund als **übersprungen** gezählt, nie als „ok“.

## 4. Ergebnis des letzten Laufs (nach den Korrekturen)

**448 Prüfungen: 434 ok, 12 Hinweise, 2 Warnungen, 0 Fehler, 118 übersprungen.**

### 4.1 Quellen-Kreuzvergleich

| Instrument | Datum | Quelle A | Quelle B | Differenz | Bewertung |
|---|---|---|---|---|---|
| ^TNX vs. FRED DGS10 | 11.12. | 4,883 | 4,88 | +0,003 pp | ok |
| | 14.12. | 4,859 | 4,86 | −0,001 pp | ok |
| | 15.12. | 4,839 | 4,84 | −0,001 pp | ok |
| | 16.12. | 4,895 | 4,90 | −0,005 pp | ok |
| | 17.12. | 4,971 | 4,99 | −0,019 pp | ok |
| ^IRX vs. FRED DTB3 | 11.–17.12. | 4,245 / 4,263 / 4,272 / 4,275 / 4,28 | 4,26 / 4,28 / 4,28 / 4,28 / 4,29 | max. −0,017 pp | ok |
| BZ=F vs. FRED DCOILBRENTEU | 09.12. | 89,70 | 95,70 | −6,27 % | Warnung (Future vs. Spot, Rollphase) |
| | 10.12. | 90,18 | 90,83 | −0,72 % | ok |
| | 11.12. | 84,77 | 84,37 | +0,47 % | ok |
| | 14.12. | 84,78 | 84,28 | +0,59 % | ok |
| | 15.12. | 83,17 | 83,33 | −0,19 % | ok |
| EURUSD vs. EZB (13:15 UTC) | 16.12. | 1,070893 | 1,0704 | +0,046 % | ok |
| | 17.12. | 1,071352 | 1,0711 | +0,024 % | ok |
| | 18.12. | 1,071123 | 1,0704 | +0,068 % | ok |
| EURGBP vs. EZB | 16.12. | 0,83874 | 0,83885 | −0,013 % | ok |
| | 17.12. | 0,83811 | 0,83848 | −0,044 % | ok |
| | 18.12. | 0,83639 | 0,83648 | −0,011 % | ok |
| EURCHF vs. EZB | 16.12. | 0,93263 | 0,9326 | +0,003 % | ok |
| | 17.12. | 0,92973 | 0,9302 | −0,051 % | ok |
| | 18.12. | 0,92928 | 0,9293 | −0,002 % | ok |
| GBPUSD vs. EZB-Kreuzkurs | 16.12. | 1,276357 | 1,276033 | +0,025 % | ok |
| | 17.12. | 1,27758 | 1,277431 | +0,012 % | ok |
| | 18.12. | 1,280311 | 1,279648 | +0,052 % | ok |
| USDJPY vs. EZB-Kreuzkurs | 16.12. | 162,016 | 162,0142 | +0,001 % | ok |
| | 17.12. | 161,209 | 161,1894 | +0,012 % | ok |
| | 18.12. | 161,478 | 161,5004 | −0,014 % | ok |
| BTC-EUR | 19.12. 13:27 | CoinGecko 44 290 | Yahoo 44 322,61 (1 min Abstand) | −0,074 % | ok |
| ETH-EUR | 19.12. | CoinGecko 1 462,03 | Yahoo 1 463,02 | −0,068 % | ok |
| Aktien/Indizes Anbieter A vs. B | – | – | – | – | übersprungen: nur eine aktive Kursquelle |

### 4.2 Unabhängige Nachrechnung gegen Rohdaten der Quelle

Ein eigenes Prüfskript hat die Yahoo-Rohantworten mit eigenem Parser gelesen und jede gespeicherte bzw. berechnete Kennzahl dagegen nachgerechnet. Für alle Nicht-Krypto-Instrumente stimmen exakt überein (Abweichung ≤ 1e-5 relativ, Gleitkomma-Rauschen):

- Kurs, Referenzschluss und Veränderung % (≤ 1e-14 Prozentpunkte)
- 52-Wochen-Hoch
- 250 Tagesschlüsse je Instrument
- Devisen-Tagesschluss gegen den eigenen 22:00-UTC-Schnitt (Differenz 0)
- Bereinigungsfaktor (≤ 1e-7)
- Ø-Volumen 20 Tage
- Renditen über 1 Woche, 1 Monat, YTD und 1 Jahr (≤ 1e-5 Prozentpunkte)

Die einzige Ausnahme sind VOD.L und SHEL.L. Bereinigungsfaktor sowie YTD- und 1-Jahres-Rendite weichen von Yahoos `adjclose` ab:

| Kennzahl | VOD.L | SHEL.L |
|---|---|---|
| Bereinigungsfaktor | −3,4 % | −2,5 % |
| YTD-Rendite | +4,38 pp | +4,79 pp |
| 1-Jahres-Rendite | +4,48 pp | +4,86 pp |

**Ursache:** Yahoo bereinigt Dividenden bei Pence-Titeln um den Faktor 100 zu schwach. Beispiel VOD.L am Ex-Tag 05.06.2025: Dividende 1,9542 p bei einem Vortagesschluss von 75,88 p. Richtig ist ein Faktor von 1 − 1,9542/75,88 = **0,974246**; Yahoo liefert 0,999742. malinpaulainvestieren berechnet den Faktor selbst und liegt richtig. Zur Gegenprobe: Bei SAP.DE stimmt der Faktor mit Yahoo exakt überein (0,991043).

Leitzinsen: Die gespeicherten Werte entsprechen den Rohwerten der Quelle.

- EZB: Einlagesatz 2,75 %, Hauptrefinanzierungssatz 2,90 %, gültig ab 23.12.2026 (vorher 2,50 % / 2,65 % ab 16.09.2026).
- FRED DFEDTARU: 4,25 % (Stand 19.12.2026).

### 4.3 Verbleibende Befunde (bewertet, nicht behoben)

| Befund | Bewertung | Erklärung |
|---|---|---|
| EUNL.DE, EXS1.DE: Tageskerze 18.12. fehlt | Warnung | Yahoo liefert für diesen Tag einen leeren Schlusskurs, obwohl `meta` den Kurs 130,155 um 16:35 UTC enthält. Das ist eine Lücke der Quelle. Der Kurs selbst ist vorhanden. |
| Futures (GC=F, CL=F, BZ=F): Lücke 26.11. | Hinweis | Thanksgiving: Der CME-Kalender erwartet eine verkürzte Sitzung, Yahoo liefert keine Kerze. |
| BZ=F, CL=F: Kurs vs. Schluss bzw. Referenz | Hinweis | Kontraktwechsel (Rollover): Kurs 87,80 vs. Kerze 90,02, Referenz 87,71 vs. 89,66, also im gleichen Verhältnis. Kurs und Referenz stammen aus dem neuen Kontrakt, die Kerzen noch aus dem alten. Automatisch erkannt. |
| SPY: Referenzschluss 716,803 vs. Vortagesschluss 719,14 | Hinweis | Ex-Tag 18.12.2026, Dividende 2,337. 719,14 − 2,337 = 716,803 entspricht der Yahoo-Konvention; die Veränderung zeigt damit die Gesamtrendite. |
| Devisen: Kurszeit Samstag 05:34 UTC | Hinweis | Nachzügler-Ticks am Wochenende; sie werden dem Freitag zugeordnet. |
| Quarantäne: VOD.L/SHEL.L 01.05.2024 | korrekt in Quarantäne | Yahoo-Kerze widersprüchlich: Eröffnung 28,75 außerhalb von Tief/Hoch [28,145; 28,175]. |

## 5. Gefundene und behobene Fehler

| # | Fehler | Nachweis | Behebung |
|---|---|---|---|
| 1 | ^TNX/^IRX-Kurse landeten in Quarantäne | Yahoo liefert Tageshoch/-tief = 0.0 als Platzhalter | `yahoo_public._range_value`: exakter Nullwert bei Kurs ≠ 0 gilt als „nicht geliefert“ |
| 2 | Futures-Tageskerzen einen Tag zu früh datiert (freitags fehlend, sonntags vorhanden) | Yahoo-Zeitstempel 00:00 New York (05:00 UTC), ausgewertet in Chicago-Zeit (CME) | `ingest.yahoo_daily_dates`: Handelsdatum in Yahoos `exchangeTimezoneName` |
| 3 | Devisen-Tagesschluss ≈ Eröffnungskurs | Median \|Schluss/Tagesende − 1\| = 0,26 % gegenüber \|Schluss/Kurs um 00:00 − 1\| = 0,03 % | Tageskerzen aus Stundenkerzen, Tag [D−1 22:00, D 22:00) UTC (`fx_daily_from_hourly`); ältere Historie: Schluss = Eröffnung der Folgekerze (`fx_close_from_next_open`) |
| 4 | Viele Devisen- und Krypto-Kerzen in Quarantäne → Lücken | Hoch/Tief schlossen Eröffnung/Schluss nicht ein | Spanne auf gehandelte Kurse erweitert. Quarantäne 306 → 2, Instrumente mit Lücken 5 → 0. |
| 5 | CoinGecko-Historie brach ab | `days=max` → HTTP 401 (öffentliche API) | höchstens 365 Tage je Abruf |
| 6 | Krypto-Veränderung 24 h falsch (Währungsmix) | BTC/EUR: absolutes Feld (USD-basiert) ergibt 7,60 %, Prozentfeld in EUR 7,98 %, Yahoo BTC-EUR 7,96 % | Veränderung und Referenz aus `price_change_percentage_24h_in_currency` |
| 7 | Letzter Devisen-Tagesschluss im Backfill veraltet | EURCHF-Kerze 0,93008 vs. Kurs 0,9267 (die letzte Kerze hatte keine Folgekerze) | mit Stundenaggregation („1mo“) zusammengeführt |
| 8 | US-Renditen nach Handelsschluss als „veraltet“ angezeigt | Yahoo `currentTradingPeriod` ^TNX/^IRX: 13:20–20:00 UTC (08:20–15:00 New York). Mit dem NYSE-Kalender (bis 21:00 UTC) galt der Schlusswert 19:59:54 UTC als veraltet. | eigener Kalender `XCBF_RATES` (Handelstage NYSE, 08:20–15:00 ET, verkürzte Tage bis 14:00 ET) und zentrale Zuordnung `calendar_mic_for` |

Zu jedem Punkt gibt es einen Regressionstest: `tests/unit/data/test_market_fixes.py` und `tests/unit/data/test_reconcile.py`.

## 6. Grenzen

- **FRED:** Der schlüssellose fredgraph-Endpunkt wurde während des Laufs für SP500, NASDAQCOM, DJIA, VIXCLS, DCOILWTICO und zuletzt auch DGS10 mit HTTP 403 (Akamai) beantwortet. Die Bot-Sperre wird nicht umgangen. Betroffene Prüfungen gelten als „übersprungen“ mit Grund; die Werte in 4.1 stammen aus den Abrufen davor. Im Betrieb behebt ein FRED-API-Schlüssel das Problem.
- **Fundamentaldaten:** SEC war nicht erreichbar, deshalb gibt es keine echten Fundamentaldaten. Die Prüfungen von Marktkapitalisierung und KGV/KBV/Dividendenrendite wurden mit echten Daten übersprungen und nur mit Unit-Tests abgesichert.
- **Anbieter A vs. B:** Mit nur einer Kursquelle (Yahoo, inoffiziell) fehlt der Kreuzvergleich für Aktien, Indizes und ETFs. Er läuft automatisch, sobald zwei Kursanbieter mit Schlüssel aktiv sind.
- **Futures vs. Spot:** Die Basis und die Rollzeitpunkte führen zu Abweichungen von mehreren Prozent; die Schwelle ist entsprechend weit (3 % / 10 %).
- **Yahoo-Konventionen:** Am Ex-Tag ist der Referenzschluss um die Dividende bereinigt. `adjclose` von Pence-Titeln ist falsch, malinpaulainvestieren rechnet selbst.
- **Krypto-Historie:** Die öffentliche CoinGecko-API liefert höchstens 365 Tage.
- **Feiertage:** Anleihemarkt-Feiertage (SIFMA), an denen die NYSE handelt, kennt der Kalender `XCBF_RATES` nicht.
- **Lizenz:** Yahoo ist inoffiziell und wird nur dem Eigentümer angezeigt (`mi.data.licensing`). Öffentlich angezeigt werden nur Quellen, die das erlauben.
