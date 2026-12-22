// Strichcodes von Lebensmitteln: Prüfziffer, Vereinheitlichung und Vergleich (EAN-13, EAN-8, UPC-A, UPC-E, GTIN-14).
// Gleiche Regeln wie der Server (strivon_api/produkt.py): UPC-E → UPC-A, GTIN-14 mit führender 0 → EAN-13.

const digitsOf = raw => String(raw ?? '').replace(/\D/g, '');

/** Prüfziffer (Modulo 10, Gewichte 3/1 von rechts) für die Ziffern ohne Prüfziffer. */
export function checkDigit(body) {
  let sum = 0;
  [...String(body)].reverse().forEach((d, i) => { sum += Number(d) * (i % 2 === 0 ? 3 : 1); });
  return (10 - (sum % 10)) % 10;
}

/** EAN-8, UPC-A (12), EAN-13 oder GTIN-14 mit gültiger Prüfziffer. */
export function isGTIN(raw) {
  const s = digitsOf(raw);
  return [8, 12, 13, 14].includes(s.length) && checkDigit(s.slice(0, -1)) === Number(s.at(-1));
}

/** UPC-E (8 Ziffern: Zahlensystem 0/1, 6 Ziffern, Prüfziffer) → UPC-A (12 Ziffern); null, wenn es keiner ist. */
export function expandUPCE(raw) {
  const s = digitsOf(raw);
  if (!/^[01]\d{7}$/.test(s)) return null;
  const ns = s[0], d = s.slice(1, 7), check = s[7], last = d[5];
  let body;
  if ('012'.includes(last)) body = `${ns}${d.slice(0, 2)}${last}0000${d.slice(2, 5)}`;
  else if (last === '3') body = `${ns}${d.slice(0, 3)}00000${d.slice(3, 5)}`;
  else if (last === '4') body = `${ns}${d.slice(0, 4)}00000${d[4]}`;
  else body = `${ns}${d.slice(0, 5)}0000${last}`;
  return checkDigit(body) === Number(check) ? body + check : null;
}

/**
 * Gescannte oder getippte Ziffern → prüfbare GTIN oder null.
 * format (optional, z. B. 'upc_e' aus BarcodeDetector oder 'org.gs1.UPC-E' aus iOS) hilft bei 8 Ziffern.
 */
export function canonicalGTIN(raw, format = '') {
  let s = digitsOf(raw);
  const upce = /upc[-_]?e/i.test(String(format));
  if (upce && s.length === 7) s = '0' + s; // manche Leser lassen das Zahlensystem 0 weg
  if (upce && s.length === 8) { const a = expandUPCE(s); if (a) return a; }
  if (s.length === 14 && s.startsWith('0') && isGTIN(s)) s = s.slice(1);
  if (isGTIN(s)) return s;
  return s.length === 8 ? expandUPCE(s) : null;
}

/** Vergleichsschlüssel: dieselbe Ware als UPC-A, EAN-13 mit führender 0 oder GTIN-14 ergibt denselben Schlüssel. */
export function gtinKey(raw) {
  const c = canonicalGTIN(raw);
  return c ? c.padStart(14, '0') : null;
}

/** Bezeichnen zwei Nummern dieselbe Ware? */
export function sameGTIN(a, b) {
  const ka = gtinKey(a);
  return !!ka && ka === gtinKey(b);
}

/**
 * Gegen Fehllesungen beim Live-Scannen: Ein Code gilt erst, wenn er `need`-mal innerhalb von `windowMs` gelesen wurde.
 * Codes ohne gültige Prüfziffer zählen nie. Gibt eine Funktion zurück: (raw, format, now) → GTIN oder null.
 */
export function confirmer({ need = 2, windowMs = 1500 } = {}) {
  let last = null, count = 0, at = 0;
  return (raw, format = '', now = Date.now()) => {
    const code = canonicalGTIN(raw, format);
    if (!code) return null;
    if (code === last && now - at <= windowMs) count += 1; else { last = code; count = 1; }
    at = now;
    return count >= need ? code : null;
  };
}
