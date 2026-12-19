# Wünsche von F-MARKETS

## An F-DATA

1. **Krypto-Globalwerte:** Bitte `read.crypto_global(db) -> dict | None` anbieten oder die CoinGecko-Antwort von
   `/global` (roh oder als `data`) im `AppSetting` mit dem Schlüssel `data:crypto_global` speichern. `mi.markets.assets` normalisiert
   beide Formen. Ohne diese Daten wird nur die Summe der erfassten Coins gezeigt, gekennzeichnet als „berechnet“.
2. **Index-Kennung:** Bitte für Leitindizes `meta.index_code` setzen (`DAX`, `MDAX`, `SPX`, `NDX`, `DJI`, `MSCIW`,
   `SX5E`, `UKX`, `N225`, `HSI`). Ohne Kennung wird über Ticker-Kandidaten oder den Namen erkannt.
3. **Rohstoffe:** Bitte `meta.contract` (z. B. „Brent Front-Month, ICE“) und `meta.unit` (z. B. „USD/Barrel“)
   setzen. `meta.category` dient der Gruppierung (Energie, Edelmetalle …).
4. **Anleihen/Zinsen:** Bitte bei Renditen `meta.unit` mit „%“ oder „Rendite“ angeben, damit die Veränderung in Basispunkten erscheint.
5. **Liquidität und Größe:** Bitte `quotes.avg_volume_20d` und `quotes.market_cap` füllen, soweit lizenzrechtlich verfügbar. Die Heatmap
   nach Marktkapitalisierung und der Movers-Filter brauchen diese Werte. Fehlende Werte werden ausgeschlossen, nicht geschätzt.
6. **FX:** Wechselkurse als Instrumente `asset_class="fx"` mit Ticker `EURUSD` usw. (wie `read.fx_rate`). Daraus
   werden die Kreuzmatrix und die EUR-Umrechnung des Umsatzes gebildet.

## An F-AI

- `Analysis(component="market")` enthält nur deterministische Fakten (`data.method = "regelbasiert"`). Ein LLM-Text
  darf als eigene Analyse ergänzt werden und sich auf diese Fakten und Evidenzen beziehen.
