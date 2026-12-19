# Anfragen von F-RANKING an andere Bereiche

Alle Punkte sind optional; F-RANKING funktioniert ohne sie (defensive Importe, fehlender Faktor = `None`).

* **F-INSTRUMENT** `mi.analytics.technical.snapshot(db, id)`: gelesen werden `atr`/`atr14` (auch unter `indicators`),
  `support_resistance` bzw. `levels` (Liste `{price, kind: support|resistance}` oder `{support: [], resistance: []}`),
  `entry_status` (Text oder `{status}`). Fehlt etwas, rechnet F-RANKING ATR(14) und 20-Tage-Spanne selbst.
* **F-INSTRUMENT** Fundamentalquoten: `ratios.dividend_yield` und `ratios.payout_ratio` mit Einheit `%`
  speisen die Dividendenliste; `snapshot().dcf.per_share` dient als Vergleichswert in Langfrist-Ideen.
* **F-NEWS** `mi.news.scoring.factor_scores`: Kennzahlen in `FactorScore.metrics` bitte mit `credibility` (0–100),
  `media_type` und optional `url` versehen. Kennzahlen unter `credibility.min_score_for_signals` übernimmt F-RANKING
  nicht als Treiber/Quelle; Video/Social/Forum/Podcast/Blog erscheinen nur als „Meinung“.
* **F-NEWS** Kursaussagen (`predictions`, `source="quelle"`): Auswertung generisch über `expectation.direction`
  (+1/−1 oder Text), optional `target`/`target_price`, `stop`; Ergebnis in `status`/`outcome` (Trefferbilanz je `source_key`).
* **F-DATA**: Benchmarks (`^GDAXI`, `^GSPC`, `^STOXX50E`, `^FTSE`, `^N225`, `^HSI`) als Instrumente mit Tageskursen
  für die Mehrrendite der Ranglisten-Prognosen.
