// In-App-Käufe der iOS-App (StoreKit 2): Produkt-IDs und Zuordnung zu den Plänen. Reine Logik (tests/native.test.mjs).
// Preise kommen ausschließlich aus dem App Store (StrivonNative.iapProdukte) – nie aus dieser Datei.

export const IAP_IDS = { monat: 'strivon_premium_monat', jahr: 'strivon_premium_jahr', lifetime: 'strivon_premium_lifetime' };
const ORDER = ['monat', 'jahr', 'lifetime'];
const PLAN_OF = Object.fromEntries(Object.entries(IAP_IDS).map(([k, v]) => [v, k]));

/** Produkt-IDs laut Server (/konto/status → abo.apple.produkte), sonst die festen drei. */
export function iapIds(abo) {
  const ids = Array.isArray(abo?.apple?.produkte) ? abo.apple.produkte.filter(x => typeof x === 'string' && x) : [];
  return ids.length ? ids : Object.values(IAP_IDS);
}
/** Plan zu einer Produkt-ID (monat | jahr | lifetime), auch bei abweichenden IDs am Namen erkannt; sonst null. */
export function planOf(id) {
  if (PLAN_OF[id]) return PLAN_OF[id];
  const s = String(id || '').toLowerCase();
  if (/lifetime|lebenslang|dauerhaft/.test(s)) return 'lifetime';
  if (/jahr|year|annual|12m/.test(s)) return 'jahr';
  if (/monat|month|1m\b/.test(s)) return 'monat';
  return null;
}
/** App-Store-Produkte → [{k, id, titel, beschreibung, preis, preis_wert, waehrung, typ, zeitraum}] in fester Reihenfolge.
 *  Produkte ohne Anzeigepreis werden nicht gezeigt (nichts erfinden). */
export function iapPlans(produkte) {
  const seen = new Set(), out = [];
  for (const p of Array.isArray(produkte) ? produkte : []) {
    const k = planOf(p?.id);
    if (!k || seen.has(k) || typeof p.preis !== 'string' || !p.preis.trim()) continue;
    seen.add(k);
    out.push({ k, id: p.id, titel: String(p.titel || '').slice(0, 80), beschreibung: String(p.beschreibung || '').slice(0, 200), preis: p.preis.trim(),
      preis_wert: Number.isFinite(p.preis_wert) ? p.preis_wert : null, waehrung: p.waehrung || '', typ: p.typ === 'einmalig' || k === 'lifetime' ? 'einmalig' : 'abo', zeitraum: p.zeitraum || (k === 'monat' ? 'P1M' : k === 'jahr' ? 'P1Y' : null) });
  }
  return out.sort((a, b) => ORDER.indexOf(a.k) - ORDER.indexOf(b.k));
}
/** Monatspreis eines Jahresabos als Text in der Währung des App Store (nur wenn der Zahlenwert bekannt ist). */
export function perMonth(plan, locale = 'de-DE') {
  if (!plan || plan.k !== 'jahr' || !Number.isFinite(plan.preis_wert) || !plan.waehrung) return null;
  try { return new Intl.NumberFormat(locale, { style: 'currency', currency: plan.waehrung }).format(Math.floor(plan.preis_wert / 12 * 100) / 100); } catch { return null; }
}
