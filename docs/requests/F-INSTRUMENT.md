# Anfragen von F-INSTRUMENT

## An F-DATA (Fundamentaldaten, nicht blockierend)
Zusätzliche Kennzahlen im Langformat `fundamentals` (FY/Quartal), falls die Anbieter sie liefern:
`income_tax`, `pretax_income` (effektive Steuerquote für ROIC/WACC), `interest_expense` (Zinsdeckung, Fremdkapitalkosten),
`depreciation`. Ohne diese Werte rechnet F-INSTRUMENT mit gekennzeichneten Annahmen (25 % Steuer, rf + 2 % FK-Kosten).
`CompanyProfile.management` bitte als `[{name, title}]`.
