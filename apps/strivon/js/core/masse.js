// Körpermaße (Umfänge in cm): Verlauf je Maß, Veränderung seit dem ersten Eintrag und in einem Zeitraum.
// Werte liegen im Tages-Dokument metrics (id = Datum), dieselben Felder wie im Körperwerte-Fenster (views/bodysheet.js).
// Rein, in Node testbar. Keine Bewertung von „gut“ oder „schlecht“ – nur die eigenen Zahlen.
export const MASSE = [
  ['belly_cm', 'Bauch', 'Auf Höhe des Bauchnabels, entspannt ausatmen'],
  ['waist_cm', 'Taille', 'Schmalste Stelle zwischen Rippen und Becken'],
  ['hip_cm', 'Hüfte', 'Breiteste Stelle über dem Gesäß'],
  ['chest_cm', 'Brust', 'Auf Höhe der Brustwarzen, Arme locker'],
  ['arm_cm', 'Oberarm', 'Dickste Stelle, Arm locker hängend'],
  ['thigh_cm', 'Oberschenkel', 'Dickste Stelle, im Stand'],
  ['calf_cm', 'Wade', 'Dickste Stelle, im Stand'],
  ['neck_cm', 'Nacken (Hals)', 'Unterhalb des Kehlkopfs, Blick geradeaus']
];
export const MASS_GRENZEN = [15, 250];
export const MESS_TIPP = 'Am besten morgens, vor dem Essen, immer an derselben Stelle und mit demselben Maßband messen. Schwankungen von ±1 cm sind normal.';
const r1 = v => Math.round(v * 10) / 10;

/** Messpunkte eines Maßes [{date, v}], älteste zuerst. */
export function verlauf(metrics, key) {
  const out = [];
  for (const m of metrics || []) {
    const d = m?.date || m?.id, v = Number(m?.[key]);
    if (d && m[key] != null && Number.isFinite(v) && v >= MASS_GRENZEN[0] && v <= MASS_GRENZEN[1]) out.push({ date: d, v });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/** Je Maß: erster und letzter Wert, Veränderung seit Start, Anzahl Messungen. Nur Maße mit mindestens einem Wert. */
export function uebersicht(metrics) {
  const out = [];
  for (const [k, name] of MASSE) {
    const pts = verlauf(metrics, k);
    if (!pts.length) continue;
    const first = pts[0], last = pts[pts.length - 1];
    out.push({ k, name, n: pts.length, first, last, diff: pts.length > 1 ? r1(last.v - first.v) : null });
  }
  return out;
}

/** Veränderung in einem Zeitraum [von, bis]: letzter Wert im Zeitraum gegen den letzten davor (sonst den ersten im Zeitraum). */
export function aenderungIm(metrics, key, von, bis) {
  const pts = verlauf(metrics, key);
  const drin = pts.filter(p => p.date >= von && p.date <= bis);
  if (!drin.length) return null;
  const vorher = pts.filter(p => p.date < von).pop() || null;
  const start = vorher || drin[0], end = drin[drin.length - 1];
  if (start === end) return { start, end, diff: null };
  return { start, end, diff: r1(end.v - start.v) };
}

/** Eingaben (Texte, Komma erlaubt) → gültige Werte {key: zahl}; Fehler je Feld. Leeres Feld = nicht geändert. */
export function eingabenPruefen(werte) {
  const ok = {}, fehler = [];
  for (const [k, name] of MASSE) {
    const s = String(werte?.[k] ?? '').trim().replace(',', '.');
    if (!s) continue;
    const v = Number(s);
    if (!Number.isFinite(v) || v < MASS_GRENZEN[0] || v > MASS_GRENZEN[1]) { fehler.push(`${name}: bitte ${MASS_GRENZEN[0]}–${MASS_GRENZEN[1]} cm`); continue; }
    ok[k] = r1(v);
  }
  return { ok, fehler };
}

/** „+1,5 cm“ / „−2 cm“ / „±0 cm“ */
export function diffText(d) {
  if (d == null) return '';
  const a = Math.abs(d).toLocaleString('de-DE', { maximumFractionDigits: 1 });
  return `${d > 0 ? '+' : d < 0 ? '−' : '±'}${a} cm`;
}
