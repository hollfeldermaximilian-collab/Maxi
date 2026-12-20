// Kleine, reine Hilfsfunktionen ohne DOM-Abhängigkeit (auch in Node testbar).

export function uid(prefix = '') {
  const r = (globalThis.crypto && crypto.randomUUID) ? crypto.randomUUID() :
    'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
      const n = Math.random() * 16 | 0; return (c === 'x' ? n : (n & 3 | 8)).toString(16);
    });
  return prefix ? `${prefix}_${r}` : r;
}

const pad = n => String(n).padStart(2, '0');

/** Lokales Datum als YYYY-MM-DD (nie toISOString, das wäre UTC). */
export function localDate(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** YYYY-MM-DD als lokales Datum parsen (nicht als UTC). */
export function parseLocalDate(s) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(dateStr, n) {
  const d = parseLocalDate(dateStr); d.setDate(d.getDate() + n); return localDate(d);
}

export function daysBetween(a, b) {
  return Math.round((parseLocalDate(b) - parseLocalDate(a)) / 86400000);
}

/** Wochentag 0 = Montag … 6 = Sonntag */
export function weekdayMon0(dateStr) {
  return (parseLocalDate(dateStr).getDay() + 6) % 7;
}

export function startOfWeek(dateStr) {
  return addDays(dateStr, -weekdayMon0(dateStr));
}

export function isoWeek(dateStr) {
  const d = parseLocalDate(dateStr);
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const y0 = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return Math.ceil(((t - y0) / 86400000 + 1) / 7);
}

export const WEEKDAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
export const WEEKDAYS_LONG = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];

export function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }
export function round(v, d = 0) { const f = 10 ** d; return Math.round(v * f) / f; }
export function sum(arr, f = x => x) { return arr.reduce((a, x) => a + (f(x) || 0), 0); }
export function mean(arr) { return arr.length ? sum(arr) / arr.length : null; }
export function sd(arr) {
  if (arr.length < 2) return null;
  const m = mean(arr); return Math.sqrt(sum(arr, x => (x - m) ** 2) / (arr.length - 1));
}
export function groupBy(arr, f) {
  const m = new Map();
  for (const x of arr) { const k = f(x); if (!m.has(k)) m.set(k, []); m.get(k).push(x); }
  return m;
}

/** Deterministischer Hash (für reproduzierbare Tie-Breaks). */
export function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

export function deepCopy(x) { return x == null ? x : JSON.parse(JSON.stringify(x)); }

/** Nummer aus deutscher/englischer Eingabe ("32,5" / "32.5"). */
export function parseNum(s) {
  if (typeof s === 'number') return Number.isFinite(s) ? s : null;
  if (s == null) return null;
  const t = String(s).trim().replace(/\s/g, '').replace(',', '.');
  if (!t || !/^-?\d*\.?\d+$/.test(t)) return null;
  return Number(t);
}
