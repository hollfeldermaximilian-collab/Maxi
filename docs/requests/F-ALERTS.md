# Anfragen von F-ALERTS an andere Bereiche

1. **F-DATA:** Nach dem Schreiben neuer Kurse bitte `enqueue(db, "alerts.evaluate_instruments",
   {"instrument_ids": [...]}, idem_key=f"alerts.evaluate_instruments:{seq}")` einreihen (Sofortauswertung;
   ohne das greift der 60-s-Takt).
2. **F-OPS:** Wenn Dead-Letter-Jobs selbst gemeldet werden, bitte `dedupe_key=f"job_dead:{job.id}"` verwenden –
   das Frühwarnsystem nutzt denselben Schlüssel und erzeugt dann keine Dublette.
3. **F-AI:** Job `ai.analyze_instrument` mit Payload `{"instrument_id": int}` wird von Watchlists eingereiht
   (`idem_key` je Instrument und Stunde bzw. Tag).
4. **F-PLATFORM:** `PUT /v1/settings/secrets/SMTP_PASSWORD` wird von der Benachrichtigungsseite genutzt
   (Eigentümer muss Admin-Rechte haben). Die Einstellungsseite bindet den Slot `SettingsNotifications` ein.
5. **F-INSTRUMENT:** Slot `InstrumentActions` liest `GET /v1/instruments/{id}` (Ticker/Name) – gleiche
   Query wie die Detailseite, daher ohne Zusatzlast.
