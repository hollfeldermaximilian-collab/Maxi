// Zusammenhänge finden (Idee 28): Tageswerte (Schlaf, HRV, Ruhepuls, Bereitschaft, Schritte, Ernährung,
// Nahrungsergänzung, optional Zyklus) gegen die Trainingsleistung desselben Tages bzw. des Folgetags.
// Leistung = bester Satz je Übung relativ zu deiner eigenen Basis (Median der letzten Einheiten derselben Übung).
// Statistik: Spearman-Rangkorrelation, Permutationstest (deterministisch), Bootstrap-Intervall,
// Benjamini-Hochberg über alle Tests, Mindest-n, Gruppenvergleich. Bei zu wenig Daten: keine Aussage.
// Rein und deterministisch (in Node testbar). Zusammenhang ist keine Ursache.

import { addDays, hash, mean, round } from './util.js';
import { setPerformance } from './insights.js';
import { totals } from './nutrition.js';

export const CORRELATE_VERSION = 'correlate-1.0';
export const MIN_PAIRS = 12;       // Mindestzahl Tagespaare für eine Aussage
export const MIN_GROUP = 5;        // Mindestgröße je Gruppe (Gruppenvergleich, ja/nein-Werte)
export const MIN_RHO = 0.3;        // kleinere Zusammenhänge werden nicht als Befund gezeigt
export const FDR_Q = 0.05;         // Benjamini-Hochberg über alle durchgeführten Tests (streng: lieber kein Befund als ein falscher)
const PERMUTATIONS = 1999, BOOTSTRAPS = 1000;
const BASE_SESSIONS = 5, BASE_MIN = 2, BASE_DAYS = 120;

export const METHOD_TEXT = `Leistung je Einheit = bester Satz jeder Übung im Vergleich zu deinem Median der letzten ${BASE_SESSIONS} Einheiten derselben Übung (mind. ${BASE_MIN}, höchstens ${BASE_DAYS} Tage alt), gemittelt über die Übungen. Geprüft wird mit Spearman-Rangkorrelation, Permutationstest und Bootstrap-Intervall (90 %); weil viele Paare gleichzeitig geprüft werden, gilt eine Korrektur nach Benjamini-Hochberg (q = ${FDR_Q}). Gezeigt wird nur, was ab ${MIN_PAIRS} Tagen, |ρ| ≥ ${MIN_RHO} und nach Korrektur standhält.`;

/** Einflussgrößen. lag 0 = Wert desselben Tages (Morgenwerte, Nacht davor), lag 1 = Wert des Vortags. */
export const PREDICTORS = [
  { k: 'sleep_min', name: 'Schlafdauer', short: 'Schlaf', when: 'in der Nacht davor', lag: 0, unit: 'h', conv: v => v / 60, dec: 1, src: 'metrics' },
  { k: 'sleep_q', name: 'Schlafqualität', short: 'Schlafqualität', when: 'in der Nacht davor', lag: 0, unit: '/5', dec: 0, src: 'metrics' },
  { k: 'hrv', name: 'HRV', short: 'HRV', when: 'am Morgen', lag: 0, unit: 'ms', dec: 0, src: 'metrics' },
  { k: 'rhr', name: 'Ruhepuls', short: 'Ruhepuls', when: 'am Morgen', lag: 0, unit: 'bpm', dec: 0, src: 'metrics' },
  { k: 'readiness', name: 'Bereitschaft', short: 'Bereitschaft', when: 'am Morgen', lag: 0, unit: '/5', dec: 0, src: 'metrics' },
  { k: 'steps', name: 'Schritte', short: 'Schritte', when: 'am Vortag', lag: 1, unit: '', dec: 0, src: 'metrics' },
  { k: 'water_ml', name: 'Trinkmenge', short: 'Trinkmenge', when: 'am Vortag', lag: 1, unit: 'l', conv: v => v / 1000, dec: 1, src: 'metrics' },
  { k: 'kcal', name: 'Kalorien', short: 'Kalorien', when: 'am Vortag', lag: 1, unit: 'kcal', dec: 0, src: 'food' },
  { k: 'protein', name: 'Protein', short: 'Protein', when: 'am Vortag', lag: 1, unit: 'g', dec: 0, src: 'food' },
  { k: 'carbs', name: 'Kohlenhydrate', short: 'Kohlenhydrate', when: 'am Vortag', lag: 1, unit: 'g', dec: 0, src: 'food' }
];

export const OUTCOMES = [
  { k: 'perf', name: 'Leistung', unit: '%', better: 1 },
  { k: 'rpe', name: 'Anstrengung (RPE)', unit: '', better: -1 }
];

// ------------------------------------------------------------------ Statistik-Grundlagen
/** Ränge mit Durchschnittsrängen bei Gleichstand (1-basiert). */
export function ranks(xs) {
  const idx = xs.map((v, i) => [v, i]).sort((a, b) => a[0] - b[0]);
  const r = new Array(xs.length);
  for (let i = 0; i < idx.length;) {
    let j = i; while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++;
    const avg = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) r[idx[k][1]] = avg;
    i = j + 1;
  }
  return r;
}

// Schnelle Summen ohne Rückruffunktionen (gleiche Rechenreihenfolge wie util.mean → identische Ergebnisse)
function fmean(a) { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] || 0; return a.length ? s / a.length : null; }
// Tagesnummer (UTC-Tage) mit Zwischenspeicher: ersetzt daysBetween/addDays in den heißen Schleifen
const DN = new Map();
function dayNum(s) { let v = DN.get(s); if (v === undefined) { const [y, m, d] = s.split('-').map(Number); v = Date.UTC(y, m - 1, d) / 86400000; if (DN.size > 20000) DN.clear(); DN.set(s, v); } return v; }

export function pearson(x, y) {
  const n = x.length; if (n < 3) return null;
  const mx = fmean(x), my = fmean(y);
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) { const a = x[i] - mx, b = y[i] - my; sxy += a * b; sxx += a * a; syy += b * b; }
  if (sxx === 0 || syy === 0) return null;
  return sxy / Math.sqrt(sxx * syy);
}

export function spearman(x, y) { return pearson(ranks(x), ranks(y)); }

/** Kleiner, reproduzierbarer Zufallsgenerator (mulberry32). */
export function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** Zweiseitiger Permutationstest für Spearman (Ränge einmal, dann y-Ränge mischen). */
export function permutationP(x, y, { n = PERMUTATIONS, seed = 1 } = {}) {
  const rx = ranks(x), ry = ranks(y);
  const obs = pearson(rx, ry); if (obs == null) return null;
  const rand = rng(seed), p = ry.slice(), m = p.length;
  // Mittelwerte und Streuungen ändern sich durchs Mischen nicht → je Permutation nur das Kreuzprodukt
  const mx = fmean(rx), my = fmean(ry);
  const ax = new Float64Array(m); let sxx = 0, syy = 0;
  for (let i = 0; i < m; i++) { ax[i] = rx[i] - mx; sxx += ax[i] * ax[i]; syy += (ry[i] - my) ** 2; }
  const den = Math.sqrt(sxx * syy), lim = Math.abs(obs) - 1e-12;
  let hits = 0;
  for (let k = 0; k < n; k++) {
    for (let i = m - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); const t = p[i]; p[i] = p[j]; p[j] = t; }
    let sxy = 0;
    for (let i = 0; i < m; i++) sxy += ax[i] * (p[i] - my);
    if (Math.abs(sxy / den) >= lim) hits++;
  }
  return (hits + 1) / (n + 1);
}

/** Bootstrap-Perzentilintervall für Spearman. */
export function bootstrapCI(x, y, { n = BOOTSTRAPS, seed = 1, level = 0.9 } = {}) {
  const rand = rng(seed), m = x.length, out = [];
  for (let k = 0; k < n; k++) {
    const bx = new Array(m), by = new Array(m);
    for (let i = 0; i < m; i++) { const j = Math.floor(rand() * m); bx[i] = x[j]; by[i] = y[j]; }
    const r = spearman(bx, by); if (r != null) out.push(r);
  }
  if (out.length < n * 0.5) return null;
  out.sort((a, b) => a - b);
  const lo = out[Math.floor(((1 - level) / 2) * (out.length - 1))], hi = out[Math.ceil((1 - (1 - level) / 2) * (out.length - 1))];
  return [lo, hi];
}

/** Benjamini-Hochberg: angepasste p-Werte (gleiche Reihenfolge wie Eingabe). */
export function bhAdjust(ps) {
  const m = ps.length; const order = ps.map((p, i) => [p, i]).sort((a, b) => a[0] - b[0]);
  const adj = new Array(m); let prev = 1;
  for (let k = m - 1; k >= 0; k--) { const [p, i] = order[k]; prev = Math.min(prev, p * m / (k + 1)); adj[i] = Math.min(1, prev); }
  return adj;
}

const median = a => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), h = s.length >> 1; return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2; };

export function strengthWord(rho) {
  const a = Math.abs(rho);
  return a >= 0.5 ? 'deutlicher' : a >= MIN_RHO ? 'mäßiger' : 'schwacher';
}

// ------------------------------------------------------------------ Leistung je Trainingstag
/**
 * Leistungswert je Trainingstag: für jede Übung bester Satz (setPerformance) im Verhältnis zur eigenen Basis
 * (Median der letzten bis zu 5 Einheiten derselben Übung, mind. 2, ≤ 120 Tage alt). Ergebnis in % (+ besser).
 * Ausreißer (Tippfehler) werden auf ±40 % begrenzt. Dazu Session-RPE, falls eingetragen.
 */
export function sessionScores(sessions, byId) {
  const list = sessions.filter(s => s.status === 'done' && s.date).sort((a, b) => (a.started_at || a.date).localeCompare(b.started_at || b.date));
  const hist = new Map(); // variant → [{date, value}]
  const days = new Map();
  for (const s of list) {
    const best = new Map();
    for (const ex of s.exercises || []) {
      const v = byId.get(ex.variant_id);
      for (const set of ex.sets || []) {
        const p = setPerformance(set, v); if (p == null) continue;
        if (!best.has(ex.variant_id) || p > best.get(ex.variant_id)) best.set(ex.variant_id, p);
      }
    }
    const rel = [];
    for (const [vid, val] of best) {
      const sd = dayNum(s.date);
      const h = (hist.get(vid) || []).filter(x => sd - dayNum(x.date) <= BASE_DAYS && x.date < s.date).slice(-BASE_SESSIONS);
      if (h.length >= BASE_MIN) {
        const base = median(h.map(x => x.value));
        if (base > 0) rel.push(Math.max(-40, Math.min(40, (val / base - 1) * 100)));
      }
    }
    for (const [vid, val] of best) { const h = hist.get(vid) || []; h.push({ date: s.date, value: val }); hist.set(vid, h); }
    const d = days.get(s.date) || { date: s.date, perf: [], rpe: [], exercises: 0 };
    if (rel.length) { d.perf.push(mean(rel)); d.exercises += rel.length; }
    if (s.rpe >= 1 && s.rpe <= 10) d.rpe.push(s.rpe);
    days.set(s.date, d);
  }
  return [...days.values()].map(d => ({ date: d.date, perf: d.perf.length ? round(mean(d.perf), 2) : null, rpe: d.rpe.length ? mean(d.rpe) : null, exercises: d.exercises }));
}

// ------------------------------------------------------------------ Tageswerte
/**
 * Ernährung je Tag aus dem Protokoll. Tage, die deutlich unvollständig wirken (unter 50 % deines Median-Tags
 * oder unter 800 kcal), zählen nicht – sonst würde ein vergessener Eintrag wie ein Hungertag aussehen.
 */
export function foodDays(foodlog) {
  const by = new Map();
  for (const e of foodlog) { if (!e?.date || !e.food) continue; (by.get(e.date) || by.set(e.date, []).get(e.date)).push(e); }
  const raw = [];
  for (const [date, es] of by) { const t = totals(es); raw.push({ date, kcal: t.kcal.value, protein: t.protein.value, carbs: t.carbs.value }); }
  const med = median(raw.map(r => r.kcal).filter(v => v > 0));
  const min = Math.max(800, (med || 0) * 0.5);
  const out = new Map(); let skipped = 0;
  for (const r of raw) { if (!(r.kcal >= min)) { skipped++; continue; } out.set(r.date, r); }
  return { days: out, skipped, minKcal: Math.round(min) };
}

/** Einflussgrößen inkl. Nahrungsergänzung (ja/nein am Trainingstag) und optional Zyklus (Menstruation ja/nein). */
export function predictorList(supplements = [], { cycle = false } = {}) {
  const out = PREDICTORS.slice();
  for (const sp of supplements) out.push({ k: `supp:${sp.id}`, name: `${sp.name} genommen`, short: sp.name, when: 'am Trainingstag', lag: 0, unit: '', dec: 0, src: 'supp', id: sp.id, binary: true });
  if (cycle) out.push({ k: 'cycle_mens', name: 'Menstruation', short: 'Menstruation', when: 'am Trainingstag', lag: 0, unit: '', dec: 0, src: 'cycle', binary: true });
  return out;
}

function predictorValue(p, date, ctx) {
  const key = p.lag ? `${date}|${p.lag}` : null;
  const d = key ? (ctx.prev.get(key) ?? ctx.prev.set(key, addDays(date, -p.lag)).get(key)) : date;
  if (p.src === 'metrics') { const m = ctx.metrics.get(d); const v = m?.[p.k]; return typeof v === 'number' && Number.isFinite(v) ? v : null; }
  if (p.src === 'food') { const f = ctx.food.days.get(d); const v = f?.[p.k]; return typeof v === 'number' ? v : null; }
  if (p.src === 'supp') { const m = ctx.metrics.get(d); if (!ctx.suppTracked.has(d)) return null; return (m?.supps || []).includes(p.id) ? 1 : 0; }
  if (p.src === 'cycle') { const v = ctx.cycleFn?.(d); return v == null ? null : v ? 1 : 0; }
  return null;
}

// ------------------------------------------------------------------ Analyse
/**
 * @param {object} input sessions, metrics (Array), foodlog (Array), byId (Map), supplements (Array),
 *   cycleFn (optional: date → true/false/null „Menstruation an diesem Tag“).
 * @returns {{ version, scored, outcomes, findings, tested, insufficient, enough, food }}
 */
export function analyze({ sessions = [], metrics = [], foodlog = [], byId = new Map(), supplements = [], cycleFn = null } = {}) {
  const scores = sessionScores(sessions, byId);
  const metricsMap = new Map(metrics.filter(m => m?.date || m?.id).map(m => [m.date || m.id, m]));
  // Ergänzungen gelten nur an Tagen als „nicht genommen“, an denen überhaupt etwas abgehakt wurde
  // (sonst wäre „nicht erfasst“ von „nicht genommen“ nicht zu unterscheiden).
  const suppTracked = new Set([...metricsMap.values()].filter(m => Array.isArray(m.supps) && m.supps.length).map(m => m.date || m.id));
  const ctx = { metrics: metricsMap, food: foodDays(foodlog), suppTracked, cycleFn, prev: new Map() };
  const preds = predictorList(supplements, { cycle: !!cycleFn });
  const outcomes = OUTCOMES.map(o => ({ ...o, n: scores.filter(s => s[o.k] != null).length }));
  const tests = [], insufficient = [];
  for (const o of OUTCOMES) {
    const days = scores.filter(s => s[o.k] != null);
    if (!days.length) continue;
    for (const p of preds) {
      const pairs = [];
      for (const s of days) { const x = predictorValue(p, s.date, ctx); if (x != null) pairs.push({ date: s.date, x, y: s[o.k] }); }
      const xs = pairs.map(q => q.x), ys = pairs.map(q => q.y);
      const n = pairs.length;
      const distinctX = new Set(xs).size, distinctY = new Set(ys).size;
      const g1 = p.binary ? xs.filter(v => v === 1).length : null;
      const need = MIN_PAIRS;
      const tooFew = n < MIN_PAIRS || (p.binary && (g1 < MIN_GROUP || n - g1 < MIN_GROUP));
      if (tooFew || distinctX < 2 || distinctY < 2) {
        if (n > 0 || p.src !== 'supp') insufficient.push({ pred: p.k, predName: p.name, outcome: o.k, n, need, reason: tooFew ? 'n' : 'variance', groups: p.binary ? [g1, n - g1] : null });
        continue;
      }
      const seed = hash(`${p.k}|${o.k}|${n}`);
      const rho = spearman(xs, ys);
      if (rho == null) { insufficient.push({ pred: p.k, predName: p.name, outcome: o.k, n, need, reason: 'variance' }); continue; }
      const pval = permutationP(xs, ys, { seed, n: n > 80 ? 999 : PERMUTATIONS });
      tests.push({ pred: p.k, predName: p.name, p, outcome: o.k, outcomeName: o.name, n, rho: round(rho, 3), pval, ci: null, seed, xs, ys, groups: groupCompare(p, pairs) });
    }
  }
  const adj = bhAdjust(tests.map(t => t.pval));
  tests.forEach((t, i) => {
    t.q = round(adj[i], 4);
    // Bootstrap nur für Kandidaten (spart Rechenzeit; ändert kein Ergebnis).
    if (Math.abs(t.rho) >= MIN_RHO && t.q <= FDR_Q) { const ci = bootstrapCI(t.xs, t.ys, { seed: t.seed ^ 0x9e3779b9 }); t.ci = ci && [round(ci[0], 3), round(ci[1], 3)]; }
    delete t.xs; delete t.ys; delete t.seed;
    const ciOk = t.ci && (t.ci[0] > 0 || t.ci[1] < 0);
    t.robust = Math.abs(t.rho) >= MIN_RHO && t.q <= FDR_Q && ciOk && !!t.groups;
    t.strength = strengthWord(t.rho);
    t.text = describe(t);
  });
  const findings = tests.filter(t => t.robust).sort((a, b) => Math.abs(b.rho) - Math.abs(a.rho));
  const scored = scores.filter(s => s.perf != null).length;
  return {
    version: CORRELATE_VERSION, scored, rpeDays: scores.filter(s => s.rpe != null).length, outcomes,
    findings, tested: tests.filter(t => !t.robust), insufficient,
    enough: tests.length > 0, food: { days: ctx.food.days.size, skipped: ctx.food.skipped, minKcal: ctx.food.minKcal }
  };
}

/** Gruppenvergleich: ja/nein bzw. obere gegen untere Hälfte (Median-Teilung). Mittelwert der Zielgröße je Gruppe. */
export function groupCompare(p, pairs) {
  let hi, lo, cut = null, ge = false;
  if (p.binary) { hi = pairs.filter(q => q.x === 1); lo = pairs.filter(q => q.x === 0); }
  else {
    cut = median(pairs.map(q => q.x));
    hi = pairs.filter(q => q.x > cut); lo = pairs.filter(q => q.x <= cut);
    if (hi.length < MIN_GROUP) { hi = pairs.filter(q => q.x >= cut); lo = pairs.filter(q => q.x < cut); ge = true; }
  }
  if (hi.length < MIN_GROUP || lo.length < MIN_GROUP) return null;
  return { cut, ge, hi: { n: hi.length, y: round(mean(hi.map(q => q.y)), 2) }, lo: { n: lo.length, y: round(mean(lo.map(q => q.y)), 2) } };
}

const fmtN = (v, d) => (Math.round(v * 10 ** d) / 10 ** d).toFixed(d).replace('.', ',');
export function predFmt(p, v) { const x = p.conv ? p.conv(v) : v; return `${p.k === 'steps' ? Math.round(x).toLocaleString('de-DE') : fmtN(x, p.dec)}${p.unit && !p.unit.startsWith('/') ? ' ' + p.unit : p.unit}`; }
export function outcomeFmt(k, v) { return k === 'perf' ? `${v > 0 ? '+' : v < 0 ? '−' : '±'}${fmtN(Math.abs(v), 1)} %` : `RPE ${fmtN(v, 1)}`; }

/** Klartext für einen Test, ohne Ursache zu behaupten. */
export function describe(t) {
  const p = t.p, up = t.rho > 0;
  let head;
  if (p.binary) {
    const when = p.src === 'cycle' ? 'Während der Menstruation' : `An Tagen, an denen du ${p.short} genommen hast,`;
    head = t.outcome === 'perf'
      ? `${when} lief dein Training ${up ? 'besser' : 'schwächer'} als sonst.`
      : `${when} fühlte sich dein Training ${up ? 'anstrengender' : 'leichter'} an als sonst.`;
  } else {
    const more = `Mehr ${p.name} ${p.when}`;
    head = t.outcome === 'perf'
      ? `${more} ging mit ${up ? 'besserer' : 'schwächerer'} Trainingsleistung einher.`
      : `${more} ging mit ${up ? 'höherer' : 'niedrigerer'} gefühlter Anstrengung einher.`;
    if (p.k === 'rhr') head = t.outcome === 'perf' ? `Ein höherer Ruhepuls am Morgen ging mit ${up ? 'besserer' : 'schwächerer'} Trainingsleistung einher.` : `Ein höherer Ruhepuls am Morgen ging mit ${up ? 'höherer' : 'niedrigerer'} gefühlter Anstrengung einher.`;
  }
  const g = t.groups;
  let detail = '';
  if (g) {
    const a = p.binary ? (p.src === 'cycle' ? 'während' : 'genommen') : `${g.ge ? 'ab' : 'über'} ${predFmt(p, g.cut)}`, b = p.binary ? (p.src === 'cycle' ? 'sonst' : 'nicht genommen') : `${g.ge ? 'unter' : 'bis'} ${predFmt(p, g.cut)}`;
    detail = `${a}: ${outcomeFmt(t.outcome, g.hi.y)} (${g.hi.n} Tage) · ${b}: ${outcomeFmt(t.outcome, g.lo.y)} (${g.lo.n} Tage)`;
  }
  return { head, detail, strength: `${strengthWord(t.rho)} Zusammenhang (ρ = ${fmtN(t.rho, 2)}, n = ${t.n})` };
}
