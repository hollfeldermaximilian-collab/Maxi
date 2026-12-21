// Admin-Kennzahlen: reine Hilfen ohne DOM (Zahlen, Zeiten, Diagramm-Skala, Balken-SVG) – getestet in tests/admin.test.mjs.
// Der Server liefert nur zusammengefasste Zahlen und gekürzte E-Mail-Adressen; fehlt ein Wert, zeigen wir „–“ und erfinden nichts.

const NF = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 0 });

/** Zahl als „1.234“; fehlend/ungültig → „–“. */
export function fmtZahl(v) {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) ? NF.format(n) : '–';
}

/** Gültige Zahl oder null (für Summen/Diagramme). */
export function zahl(v) {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) ? n : null;
}

/** Anteil in Prozent als „42 %“; ohne Summe → „“. */
export function fmtAnteil(n, summe) {
  const a = zahl(n), s = zahl(summe);
  if (a == null || !s || s <= 0) return '';
  const p = (a / s) * 100;
  return `${p > 0 && p < 1 ? '<1' : NF.format(Math.round(p))} %`;
}

/** Schrittweite 1/2/5 × 10^k, mindestens 1 (Zähler sind ganze Zahlen). */
function schritt(roh) {
  if (!(roh > 0)) return 1;
  const mag = 10 ** Math.floor(Math.log10(roh));
  for (const m of [1, 2, 5, 10]) if (m * mag >= roh) return Math.max(1, m * mag);
  return Math.max(1, 10 * mag);
}

/** Y-Achse für Zähler: runder Höchstwert und höchstens fünf ganzzahlige Teilstriche ab 0. */
export function skala(max) {
  const m = zahl(max);
  if (m == null || m <= 0) return { max: 1, ticks: [0, 1] };
  const step = schritt(m / 4);
  const top = step * Math.ceil(m / step);
  const ticks = [];
  for (let t = 0; t <= top + 1e-9; t += step) ticks.push(t);
  return { max: top, ticks };
}

const tagDate = t => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(t || '')); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null; };
const WT = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
/** „1.12.“ aus „2026-12-01“. */
export const tagKurz = t => { const d = tagDate(t); return d ? `${d.getDate()}.${d.getMonth() + 1}.` : ''; };
/** „Mo, 1.12.2026“ aus „2026-12-01“. */
export const tagLang = t => { const d = tagDate(t); return d ? `${WT[d.getDay()]}, ${d.getDate()}.${d.getMonth() + 1}.${d.getFullYear()}` : ''; };

/** Zeitpunkt (ISO) relativ zu `jetzt`: „gerade eben“, „vor 5 Min.“, „vor 3 Std.“, „gestern“, sonst Datum. */
export function zeitRel(iso, jetzt = Date.now()) {
  if (!iso) return '–';
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return '–';
  const s = Math.round((jetzt - t) / 1000);
  if (s < 0) return datumZeit(iso);
  if (s < 90) return 'gerade eben';
  const min = Math.round(s / 60);
  if (min < 60) return `vor ${min} Min.`;
  const std = Math.round(min / 60);
  const a = new Date(t), j = new Date(jetzt);
  const tage = Math.round((new Date(j.getFullYear(), j.getMonth(), j.getDate()) - new Date(a.getFullYear(), a.getMonth(), a.getDate())) / 864e5);
  if (tage === 0) return `vor ${std} Std.`;
  if (tage === 1) return 'gestern';
  if (tage < 7) return `vor ${tage} Tagen`;
  return datum(iso);
}

/** „21.12.2026“ */
export function datum(iso) {
  const d = new Date(iso); if (!iso || !Number.isFinite(d.getTime())) return '–';
  return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`;
}
/** „21.12.2026, 11:42“ */
export function datumZeit(iso) {
  const d = new Date(iso); if (!iso || !Number.isFinite(d.getTime())) return '–';
  return `${datum(iso)}, ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** Stand-Angabe: heute nur Uhrzeit, sonst Datum und Uhrzeit. */
export function standText(iso, jetzt = Date.now()) {
  const d = new Date(iso); if (!iso || !Number.isFinite(d.getTime())) return '';
  const j = new Date(jetzt);
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  return d.toDateString() === j.toDateString() ? `${hm} Uhr` : `${datumZeit(iso)} Uhr`;
}

export const WEGE = { passwort: 'E-Mail & Passwort', apple: 'Apple', google: 'Google', email_code: 'E-Mail-Code', testcode: 'Testcode' };
export const APPS = { strava: 'Strava', polar: 'Polar', whoop: 'WHOOP', oura: 'Oura', fitbit: 'Fitbit', withings: 'Withings' };
const gross = k => String(k || '').replace(/_/g, ' ').replace(/^./, c => c.toUpperCase());
/** Anmeldeweg: bekannter Schlüssel → Name; fertiger Text vom Server (z. B. „Apple, Passwort“) bleibt, wie er ist. */
export const wegName = k => WEGE[k] || (/[\s,]/.test(String(k || '')) ? String(k) : gross(k));
export const appName = k => APPS[k] || gross(k);

/** Anmeldewege als sortierte Liste mit Anteil (nur gültige Zahlen; Reihenfolge: meiste zuerst, bekannte Wege vor unbekannten). */
export function wegeListe(wege) {
  if (!wege || typeof wege !== 'object') return [];
  const rows = Object.entries(wege).map(([k, v]) => ({ key: k, label: wegName(k), n: zahl(v) })).filter(r => r.n != null);
  const summe = rows.reduce((s, r) => s + r.n, 0);
  return rows.map(r => ({ ...r, anteil: summe > 0 ? r.n / summe : 0 }))
    .sort((a, b) => b.n - a.n || (a.key in WEGE ? 0 : 1) - (b.key in WEGE ? 0 : 1) || a.label.localeCompare(b.label, 'de'));
}

/** Verlauf nach Tag sortiert, nur Einträge mit gültigem Tag; `feld` ('neu' | 'aktiv') als Zahl oder null. */
export function reihe(verlauf, feld) {
  if (!Array.isArray(verlauf)) return [];
  return verlauf.filter(p => p && tagDate(p.tag)).map(p => ({ tag: String(p.tag).slice(0, 10), n: zahl(p[feld]) }))
    .sort((a, b) => (a.tag < b.tag ? -1 : a.tag > b.tag ? 1 : 0));
}
/** Hat die Reihe mindestens einen echten Wert? */
export const hatWerte = r => r.some(p => p.n != null);

const xml = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/**
 * Balkendiagramm als SVG-Text in echten Pixeln (viewBox = Breite × Höhe, Schrift 11 px).
 * punkte: [{tag, n}] (n = null → kein Balken, im Tooltip „–“). einheit: (n) → „5 neue Konten“.
 */
export function balkenSVG(punkte, { breite = 560, hoehe = 180, einheit = n => String(n), titel = '' } = {}) {
  const W = Math.max(200, Math.round(breite)), H = Math.max(120, Math.round(hoehe));
  const werte = punkte.map(p => p.n).filter(n => n != null);
  const sk = skala(werte.length ? Math.max(...werte) : 0);
  const padL = 8 + 7 * String(fmtZahl(sk.max)).length, padR = 4, padT = 8, padB = 22;
  const iw = W - padL - padR, ih = H - padT - padB;
  const y = v => padT + ih - (v / sk.max) * ih;
  const n = punkte.length || 1, slot = iw / n, bw = Math.max(2, Math.min(18, slot * 0.64));
  const grid = sk.ticks.map(t => `<line class="adm-gl${t === 0 ? ' base' : ''}" x1="${padL}" x2="${W - padR}" y1="${y(t).toFixed(1)}" y2="${y(t).toFixed(1)}"/><text class="adm-ax" x="${padL - 6}" y="${(y(t) + 3.5).toFixed(1)}" text-anchor="end">${fmtZahl(t)}</text>`).join('');
  // Datum unten: jede Woche einmal, ausgerichtet auf den letzten Tag (der rechte Rand ist immer beschriftet)
  const jede = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(iw / 56))));
  const last = punkte.length - 1;
  const xs = punkte.map((p, i) => {
    if ((last - i) % jede !== 0) return '';
    const t = tagKurz(p.tag), halb = t.length * 3.4, mx = padL + slot * i + slot / 2;
    // am Rand nicht abschneiden: dort bündig statt mittig
    const [x, a] = mx + halb > W ? [W - 1, 'end'] : mx - halb < 0 ? [1, 'start'] : [mx, 'middle'];
    return `<text class="adm-ax" x="${x.toFixed(1)}" y="${H - 6}" text-anchor="${a}">${xml(t)}</text>`;
  }).join('');
  const bars = punkte.map((p, i) => {
    const x = padL + slot * i, cx = x + (slot - bw) / 2;
    const tip = `${tagLang(p.tag)}: ${p.n == null ? '–' : einheit(p.n)}`;
    const bar = p.n != null && p.n > 0 ? `<rect class="adm-bar${i === last ? ' now' : ''}" x="${cx.toFixed(1)}" y="${y(p.n).toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(1, ih - (y(p.n) - padT)).toFixed(1)}" rx="${Math.min(3, bw / 2).toFixed(1)}"/>` : '';
    return `<g class="adm-slot"><title>${xml(tip)}</title><rect class="adm-hit" x="${x.toFixed(1)}" y="${padT}" width="${slot.toFixed(1)}" height="${ih}"/>${bar}</g>`;
  }).join('');
  return `<svg class="adm-svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${xml(titel)}">${grid}${bars}${xs}</svg>`;
}

/** Kurzzeile unter der Diagramm-Überschrift: „zusammen 212 · höchstens 14 an einem Tag“. */
export function reiheKurz(r, { summe = true } = {}) {
  const w = r.filter(p => p.n != null);
  if (!w.length) return 'keine Daten';
  const sum = w.reduce((s, p) => s + p.n, 0), max = Math.max(...w.map(p => p.n));
  const ab = r[0]?.n == null ? ` · erfasst seit ${tagKurz(w[0].tag)}` : ''; // Tage vor dem Server-Update haben keine Zahl
  return `${summe ? `zusammen ${fmtZahl(sum)}` : `im Schnitt ${fmtZahl(Math.round(sum / w.length))}`} · höchstens ${fmtZahl(max)} an einem Tag${ab}`;
}

/** Kurzbeschreibung einer Reihe für Bildschirmleser: Summe und Höchstwert. */
export function reiheText(r, name, { summe = true } = {}) {
  const w = r.filter(p => p.n != null);
  if (!w.length) return `${name}: keine Daten`;
  const sum = w.reduce((s, p) => s + p.n, 0), max = Math.max(...w.map(p => p.n));
  const teil = summe ? `zusammen ${fmtZahl(sum)}` : `im Schnitt ${fmtZahl(Math.round(sum / w.length))} pro Tag`;
  return `${name}, letzte ${r.length} Tage: ${teil}, höchstens ${fmtZahl(max)} an einem Tag`;
}
