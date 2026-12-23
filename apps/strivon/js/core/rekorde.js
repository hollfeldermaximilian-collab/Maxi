// Rekorde & Kurven: Bestleistungen je Übung, Verlauf über die Zeit, Rekord-Erkennung live im Training.
// Reine Funktionen (testbar); Ereignis „Neuer Rekord“ für andere Teile der App (z. B. Teilen an Freunde).

import { isWork, isComparableWork, setVolume, e1rm, e1rmEligible } from './stats.js';

const LOADED = new Set(['total', 'per_dumbbell', 'per_side', 'bodyweight_plus', 'machine_stack', 'cable_stack']);
export const REKORD_HINWEIS = 'Geschätztes 1RM (Maximalkraft für 1 Wiederholung) = Mittel aus Epley und Brzycki, nur aus Sätzen mit 1–12 Wdh. Schätzung, kein gemessener Wert (±5–10 %).';

/** Brzycki: Last × 36 / (37 − Wdh.), sinnvoll für 1–12 Wdh. */
export function brzycki(weight, reps) {
  if (!(weight > 0) || !(reps >= 1) || reps > 12) return null;
  return reps === 1 ? weight : weight * 36 / (37 - reps);
}
/** Geschätztes 1RM: Mittel aus Epley und Brzycki (beide nur 1–12 Wdh.). */
export function e1rmSchaetzung(weight, reps) {
  const a = e1rm(weight, reps), b = brzycki(weight, reps);
  return a == null || b == null ? null : Math.round((a + b) / 2 * 10) / 10;
}

const r1 = x => Math.round(x * 10) / 10;
const gewichtet = v => !!v && LOADED.has(v.load_basis);
export const ARTEN = {
  gewicht: { name: 'Schwerstes Gewicht', kurz: 'Gewicht', einheit: 'kg' },
  e1rm: { name: 'Geschätztes 1RM', kurz: '1RM (Schätzung)', einheit: 'kg' },
  wdh: { name: 'Meiste Wiederholungen', kurz: 'Wdh.', einheit: 'Wdh.' },
  volumen: { name: 'Größtes Volumen', kurz: 'Volumen', einheit: 'kg' },
  zeit: { name: 'Längste Zeit', kurz: 'Zeit', einheit: 's' },
};

/** Kennzahlen einer Übung in einer Einheit: { gewicht, gewichtWdh, e1rm, wdh, volumen, zeit } (null = nicht vorhanden). */
export function kennzahlen(sets, v) {
  const out = { gewicht: null, gewichtWdh: null, e1rm: null, wdh: null, volumen: null, zeit: null };
  let vol = 0;
  for (const s of sets || []) {
    if (!isComparableWork(s)) continue;
    vol += setVolume(s, v);
    if (gewichtet(v) && s.weight_kg > 0) {
      if (out.gewicht == null || s.weight_kg > out.gewicht || (s.weight_kg === out.gewicht && (s.reps || 0) > (out.gewichtWdh || 0))) { out.gewicht = s.weight_kg; out.gewichtWdh = s.reps || null; }
      const e = e1rmEligible(v) || v?.log_type === 'weight_reps' ? e1rmSchaetzung(s.weight_kg, s.reps) : null;
      if (e != null && (out.e1rm == null || e > out.e1rm)) out.e1rm = e;
    }
    if (s.reps > 0 && (out.wdh == null || s.reps > out.wdh)) out.wdh = s.reps;
    if (s.sec > 0 && (out.zeit == null || s.sec > out.zeit)) out.zeit = s.sec;
  }
  if (vol > 0) out.volumen = r1(vol);
  return out;
}

/** Bestleistungen einer Übung über alle abgeschlossenen Einheiten: { art: { wert, datum, session_id, wdh? } }. */
export function bestleistungen(variantId, sessions, v) {
  const best = {};
  const done = (sessions || []).filter(s => s.status === 'done').sort((a, b) => (a.started_at || '').localeCompare(b.started_at || ''));
  for (const s of done) {
    for (const ex of s.exercises || []) {
      if (ex.variant_id !== variantId) continue;
      const k = kennzahlen(ex.sets, v);
      for (const art of Object.keys(ARTEN)) {
        if (k[art] == null) continue;
        if (!best[art] || k[art] > best[art].wert) best[art] = { wert: k[art], datum: s.date, session_id: s.id, ...(art === 'gewicht' ? { wdh: k.gewichtWdh } : {}) };
      }
    }
  }
  return best;
}

/** Zeitraum-Grenze (ISO-Datum) für '1m' | '3m' | '1j' | 'alle'. */
export function abDatum(zeitraum, heute = new Date()) {
  const m = { '1m': 1, '3m': 3, '1j': 12 }[zeitraum];
  if (!m) return null;
  const d = new Date(heute); d.setMonth(d.getMonth() - m);
  return d.toISOString().slice(0, 10);
}

/** Verlauf einer Kennzahl je Einheit: [{ datum, wert, rekord }] aufsteigend; rekord = neuer Höchstwert bis dahin. */
export function verlauf(variantId, sessions, v, art = 'e1rm', zeitraum = 'alle', heute = new Date()) {
  const ab = abDatum(zeitraum, heute);
  const done = (sessions || []).filter(s => s.status === 'done').sort((a, b) => (a.started_at || '').localeCompare(b.started_at || ''));
  const out = []; let hoch = -Infinity;
  for (const s of done) {
    const sets = (s.exercises || []).filter(e => e.variant_id === variantId).flatMap(e => e.sets || []);
    if (!sets.some(isWork)) continue;
    const w = kennzahlen(sets, v)[art];
    if (w == null) continue;
    const rekord = w > hoch && hoch > -Infinity; if (w > hoch) hoch = w;
    if (!ab || s.date >= ab) out.push({ datum: s.date, wert: w, rekord });
  }
  return out;
}

/** Sinnvollste Kennzahl einer Übung für die Kurve. */
export function hauptArt(v) {
  if (v?.log_type === 'time') return 'zeit';
  if (!gewichtet(v)) return 'wdh';
  return v?.log_type === 'weight_reps' ? 'e1rm' : 'gewicht';
}
/** Kennzahlen, die für die Übung Sinn ergeben (für die Umschalter). */
export function artenFuer(v) {
  if (v?.log_type === 'time') return ['zeit'];
  if (!gewichtet(v)) return ['wdh'];
  return v?.log_type === 'weight_reps' ? ['e1rm', 'gewicht', 'wdh', 'volumen'] : ['gewicht', 'volumen'];
}

/** Alle Rekorde: je Übung die Hauptkennzahl mit Datum, neueste zuerst. */
export function meineRekorde(sessions, byId) {
  const ids = new Set();
  for (const s of sessions || []) if (s.status === 'done') for (const ex of s.exercises || []) if ((ex.sets || []).some(isWork)) ids.add(ex.variant_id);
  const out = [];
  for (const id of ids) {
    const v = byId.get(id); if (!v) continue;
    const b = bestleistungen(id, sessions, v), art = hauptArt(v);
    if (!b[art]) continue;
    const n = verlauf(id, sessions, v, art).length;
    out.push({ variant_id: id, name: v.name, art, ...b[art], alle: b, einheiten: n });
  }
  return out.sort((a, b) => (b.datum || '').localeCompare(a.datum || '') || a.name.localeCompare(b.name, 'de'));
}

/**
 * Prüft einen gerade abgeschlossenen Satz gegen alle früheren Einheiten und die schon erledigten Sätze dieser Einheit.
 * Erste Einheit einer Übung = Ausgangswert, kein Rekord. Rückgabe: [{ art, wert, vorher }] (leer = kein Rekord).
 */
export function satzRekorde(set, exercise, session, history, v) {
  if (!isComparableWork(set)) return [];
  const frueher = (history || []).filter(s => s.status === 'done' && s.id !== session?.id);
  const vorher = bestleistungen(exercise.variant_id, frueher, v);
  if (!Object.keys(vorher).length) return [];
  // schon in dieser Einheit erreichte Werte (ohne diesen Satz) zählen als Messlatte mit
  const andere = (session?.exercises || []).filter(e => e.variant_id === exercise.variant_id).flatMap(e => e.sets || []).filter(s => s !== set && s.id !== set.id);
  const heute = kennzahlen(andere, v), neu = kennzahlen([set], v);
  const out = [];
  for (const art of ['gewicht', 'e1rm', 'wdh', 'zeit']) {
    if (neu[art] == null || !vorher[art]) continue;
    if (art === 'wdh' && gewichtet(v)) continue; // Wdh.-Rekord nur bei Übungen ohne Gewicht
    const latte = Math.max(vorher[art].wert, heute[art] ?? -Infinity);
    if (neu[art] > latte) out.push({ art, wert: neu[art], vorher: vorher[art].wert });
  }
  // Volumen: erst bei Überschreiten des Bestwerts, und nur einmal pro Einheit
  if (vorher.volumen && neu.volumen != null) {
    const vol = r1((heute.volumen || 0) + neu.volumen);
    if (vol > vorher.volumen.wert && (heute.volumen || 0) <= vorher.volumen.wert) out.push({ art: 'volumen', wert: vol, vorher: vorher.volumen.wert });
  }
  return out;
}

// ------------------------------------------------------------------ Ereignis „Neuer Rekord“
const hoerer = new Set();
/** Auf neue Rekorde hören: fn({ variant_id, name, rekorde: [{art, wert, vorher}], set, session_id, at }). Rückgabe: Abmelden. */
export function onRekord(fn) { hoerer.add(fn); return () => hoerer.delete(fn); }
/** Neuen Rekord melden (Training live). Zusätzlich als DOM-Ereignis „strivon:rekord“ (detail wie oben). */
export function meldeRekord(detail) {
  for (const fn of hoerer) { try { fn(detail); } catch { /* ein Hörer darf die anderen nicht stören */ } }
  try { globalThis.dispatchEvent?.(new CustomEvent('strivon:rekord', { detail })); } catch { /* ohne DOM (Tests) */ }
}

/** Text eines Rekords („Bankdrücken: 100 kg (vorher 97,5 kg)“) – Einheiten in kg/s, Anzeige übernimmt die Ansicht. */
export function rekordText(r, fmt = x => String(x).replace('.', ',')) {
  const e = ARTEN[r.art]?.einheit || '';
  return `${ARTEN[r.art]?.name || r.art}: ${fmt(r.wert)} ${e}${r.vorher != null ? ` (vorher ${fmt(r.vorher)} ${e})` : ''}`;
}

// ------------------------------------------------------------------ Kurve (SVG, zeitlich skaliert)
/** SVG-Kurve für Punkte [{ datum, wert, rekord }]; x nach Datum, Rekorde hervorgehoben. */
export function kurveSVG(punkte, { breite = 340, hoehe = 170, fmt = x => String(x), einheit = '' } = {}) {
  const p = (punkte || []).filter(x => x && x.wert != null && x.datum);
  if (!p.length) return '';
  const pl = 40, pr = 12, pt = 14, pb = 24;
  const ts = p.map(x => Date.parse(x.datum)), t0 = Math.min(...ts), t1 = Math.max(...ts);
  let lo = Math.min(...p.map(x => x.wert)), hi = Math.max(...p.map(x => x.wert));
  if (lo === hi) { lo -= 1; hi += 1; }
  const pad = (hi - lo) * 0.15; lo -= pad; hi += pad;
  const X = t => pl + (t1 === t0 ? (breite - pl - pr) / 2 : (t - t0) / (t1 - t0) * (breite - pl - pr));
  const Y = w => pt + (1 - (w - lo) / (hi - lo)) * (hoehe - pt - pb);
  const pts = p.map((x, i) => [X(ts[i]), Y(x.wert)]);
  const linie = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join('');
  const flaeche = `${linie}L${pts[pts.length - 1][0].toFixed(1)} ${hoehe - pb}L${pts[0][0].toFixed(1)} ${hoehe - pb}Z`;
  const ticks = [lo + pad, (lo + hi) / 2, hi - pad];
  const dat = d => new Date(d).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' });
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const bestI = p.reduce((b, x, i) => (x.wert > p[b].wert ? i : b), 0);
  return `<svg class="rk-kurve" viewBox="0 0 ${breite} ${hoehe}" role="img" aria-label="Verlauf: ${p.length} Einheiten, Bestwert ${esc(fmt(p[bestI].wert))} ${esc(einheit)}">
    <defs><linearGradient id="rk-g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--accent)" stop-opacity=".28"/><stop offset="1" stop-color="var(--accent)" stop-opacity="0"/></linearGradient></defs>
    ${ticks.map(t => `<line x1="${pl}" x2="${breite - pr}" y1="${Y(t).toFixed(1)}" y2="${Y(t).toFixed(1)}" class="rk-raster"/><text x="${pl - 6}" y="${(Y(t) + 4).toFixed(1)}" text-anchor="end">${esc(fmt(t))}</text>`).join('')}
    ${p.length > 1 ? `<path d="${flaeche}" fill="url(#rk-g)"/><path d="${linie}" class="rk-linie"/>` : ''}
    ${pts.map(([x, y], i) => `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${p[i].rekord || i === bestI ? 5 : 3.2}" class="${p[i].rekord || i === bestI ? 'rk-pkt rk-best' : 'rk-pkt'}"><title>${esc(dat(p[i].datum))}: ${esc(fmt(p[i].wert))} ${esc(einheit)}${p[i].rekord ? ' – Rekord' : ''}</title></circle>`).join('')}
    <text x="${pl}" y="${hoehe - 6}">${esc(dat(p[0].datum))}</text>${p.length > 1 ? `<text x="${breite - pr}" y="${hoehe - 6}" text-anchor="end">${esc(dat(p[p.length - 1].datum))}</text>` : ''}
  </svg>`;
}
