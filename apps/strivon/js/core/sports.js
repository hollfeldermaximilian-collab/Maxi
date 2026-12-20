// Training nach Sportart: Sportarten, eigene Übungen, Workouts (Vorlagen), Intervall-Schritte und Statistik.
// Rein und deterministisch, ohne DOM und ohne Speicher – in Node testbar.

export const SPORTS_VERSION = 'sports-1.0';

/**
 * Sportarten der Trainings-Übersicht. mode: 'sets' = Übungen mit Sätzen (Krafttraining),
 * 'cardio' = Dauer/Distanz/Intervalle. acts = Sportarten-Schlüssel gespeicherter Aktivitäten (activities.sport).
 */
export const SPORT_TYPES = [
  { key: 'strength', name: 'Krafttraining', mode: 'sets', acts: [] },
  { key: 'run', name: 'Laufen', mode: 'cardio', acts: ['run'], pace: true, gps: true },
  { key: 'bike', name: 'Radfahren', mode: 'cardio', acts: ['bike'], speed: true, gps: true },
  { key: 'walk', name: 'Gehen', mode: 'cardio', acts: ['walk'], pace: true, gps: true },
  { key: 'hike', name: 'Wandern', mode: 'cardio', acts: ['hike'], pace: true, gps: true },
  { key: 'swim', name: 'Schwimmen', mode: 'cardio', acts: ['swim'], per100: true },
  { key: 'row', name: 'Rudern', mode: 'cardio', acts: ['row'], per500: true },
  { key: 'hiit', name: 'HIIT/Intervalle', mode: 'cardio', acts: ['hiit'], intervalDefault: true },
  { key: 'yoga', name: 'Mobility/Yoga', mode: 'cardio', acts: ['yoga', 'mobility'] },
  { key: 'other', name: 'Sonstiges', mode: 'cardio', acts: ['team', 'other'] }
];
export const SPORT_BY_KEY = Object.fromEntries(SPORT_TYPES.map(s => [s.key, s]));
export const sportInfo = key => SPORT_BY_KEY[key] || SPORT_BY_KEY.other;

/** Sportart einer gespeicherten Aktivität (unbekannte Werte → Sonstiges). */
export function sportOfActivity(a) {
  const k = a?.sport;
  for (const s of SPORT_TYPES) if (s.acts.includes(k)) return s.key;
  return 'other';
}

/** Sportart einer Kraft-Session: gespeichertes Feld, sonst reine Mobility-Einheiten → Yoga, sonst Krafttraining. */
export function sportOfSession(s, byId = null) {
  if (s?.sport && SPORT_BY_KEY[s.sport]) return s.sport;
  const ex = s?.exercises || [];
  if (byId && ex.length && ex.every(e => byId.get(e.variant_id)?.pattern === 'mobility')) return 'yoga';
  return 'strength';
}

/** Sportart einer Vorlage – alte Vorlagen ohne Feld sind Krafttraining. */
export function templateSport(t) { return t?.sport && SPORT_BY_KEY[t.sport] ? t.sport : 'strength'; }
export function isCardioTemplate(t) { return sportInfo(templateSport(t)).mode === 'cardio'; }

// ------------------------------------------------------------------ Eigene Übungen
export const CATEGORIES = [
  { key: 'Brust', region: 'chest', primary: ['chest'], secondary: ['triceps', 'shoulders'] },
  { key: 'Rücken', region: 'back', primary: ['back'], secondary: ['biceps'] },
  { key: 'Schultern', region: 'shoulders', primary: ['shoulders'], secondary: ['triceps'] },
  { key: 'Bizeps', region: 'biceps', primary: ['biceps'], secondary: ['forearms'] },
  { key: 'Trizeps', region: 'triceps', primary: ['triceps'], secondary: [] },
  { key: 'Beine', region: 'quads', primary: ['quads'], secondary: ['glutes', 'hamstrings'] },
  { key: 'Po', region: 'glutes', primary: ['glutes'], secondary: ['hamstrings'] },
  { key: 'Bauch', region: 'core', primary: ['core'], secondary: [] },
  { key: 'Ganzkörper', region: 'full', primary: [], secondary: ['quads', 'back', 'chest'] },
  { key: 'Cardio', region: 'cardio', primary: [], secondary: [] },
  { key: 'Sonstiges', region: 'full', primary: [], secondary: [] }
];
export const CATEGORY_BY_KEY = Object.fromEntries(CATEGORIES.map(c => [c.key, c]));
export const CUSTOM_PREFIX = 'my_';
export const isCustomId = id => typeof id === 'string' && id.startsWith(CUSTOM_PREFIX);

const clampInt = (v, lo, hi, d) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
const clampNum = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };

/** Eingaben für eine eigene Übung prüfen und normalisieren. Gibt { ok, doc | error } zurück. */
export function normalizeCustomExercise(input = {}, prev = null) {
  const name = String(input.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);
  if (name.length < 2) return { ok: false, error: 'Bitte einen Namen mit mindestens 2 Zeichen eingeben.' };
  const category = CATEGORY_BY_KEY[input.category] ? input.category : 'Sonstiges';
  const kgRaw = input.kg === '' || input.kg == null ? null : Number(String(input.kg).replace(',', '.'));
  if (kgRaw != null && (!Number.isFinite(kgRaw) || kgRaw < 0 || kgRaw > 1000)) return { ok: false, error: 'Gewicht zwischen 0 und 1000 kg.' };
  const doc = {
    ...(prev || {}),
    name, category,
    kg: kgRaw == null ? null : Math.round(kgRaw * 100) / 100,
    sets: clampInt(input.sets, 1, 20, 3),
    reps: clampInt(input.reps, 1, 200, 10),
    updated_at: input.now || new Date().toISOString()
  };
  if (!prev) doc.created_at = doc.updated_at;
  return { ok: true, doc };
}

/** Eigene Übung als Katalog-Variante (gleiche Felder wie der Übungskatalog, wo sinnvoll). */
export function customVariant(doc) {
  if (!doc?.id) return null;
  const c = CATEGORY_BY_KEY[doc.category] || CATEGORY_BY_KEY.Sonstiges;
  const cardio = c.key === 'Cardio';
  return {
    id: doc.id, name: doc.name || 'Eigene Übung', name_en: '', family: doc.id, synonyms: [], custom: true, archived: !!doc.archived,
    category: c.key, region: c.region,
    muscles: { primary: [...c.primary], secondary: [...c.secondary] },
    equipment: [], implement: 'other', pattern: cardio ? 'conditioning' : 'custom', skill: 1, compound: false,
    log_type: 'weight_reps', load_basis: 'total', laterality: 'bilateral', rest: 90, status: 'own',
    setup: [], cues: [], breathing: '', safety: '',
    defaults: { kg: doc.kg ?? null, sets: doc.sets || 3, reps: doc.reps || 10 }
  };
}

// ------------------------------------------------------------------ Workouts (Vorlagen)
/** Vorlage für Krafttraining aus einfachen Zeilen { variant_id, sets, reps, kg, rest }. */
export function strengthExercises(rows) {
  return (rows || []).filter(r => r?.variant_id).map(r => {
    const n = clampInt(r.sets, 1, 20, 3), reps = clampInt(r.reps, 1, 200, 10);
    const kg = r.kg === '' || r.kg == null || !Number.isFinite(Number(r.kg)) ? null : clampNum(r.kg, 0, 1000, null);
    const rest = clampInt(r.rest, 0, 600, 90);
    return { variant_id: r.variant_id, sets: Array.from({ length: n }, () => ({ type: 'work', reps: [reps, reps], kg, weight_kg: kg, unit: 'reps', rest })) };
  });
}

/** Einfache Zeile (Sätze, Wdh., kg) aus einer gespeicherten Übung einer Vorlage. */
export function rowOf(ex) {
  const work = (ex?.sets || []).filter(s => s.type !== 'warmup');
  const s0 = work[0] || ex?.sets?.[0] || {};
  const r = Array.isArray(s0.reps) ? s0.reps : [s0.reps || 10, s0.reps || 10];
  const kg = s0.kg ?? s0.weight_kg ?? null;
  return { variant_id: ex?.variant_id, sets: work.length || (ex?.sets || []).length || 3, reps: r[1] ?? r[0] ?? 10, repsLo: r[0], kg, rest: s0.rest ?? 90, unit: s0.unit || 'reps' };
}

/** Ausdauer-Schritte aus dem Editor. interval=false → ein gleichmäßiger Block (Dauer oder Distanz). */
export function buildCardioSteps(cfg = {}) {
  const min = v => clampInt(v, 0, 600, 0) * 60;
  if (!cfg.interval) {
    const step = { kind: 'work' };
    const sec = clampInt(cfg.durationMin, 0, 1440, 0) * 60;
    const m = Math.round(clampNum(cfg.distanceKm, 0, 1000, 0) * 1000);
    if (sec) step.sec = sec;
    if (m) step.m = m;
    if (!sec && !m) step.sec = 30 * 60;
    if (cfg.target) step.target = String(cfg.target).slice(0, 60);
    return [step];
  }
  const steps = [];
  const wu = min(cfg.warmupMin), cd = min(cfg.cooldownMin);
  if (wu) steps.push({ kind: 'warmup', sec: wu });
  const work = { kind: 'work' };
  const wsec = clampInt(cfg.workSec, 0, 7200, 0), wm = clampInt(cfg.workM, 0, 100000, 0);
  if (wm) work.m = wm; else work.sec = wsec || 60;
  if (cfg.target) work.target = String(cfg.target).slice(0, 60);
  const rest = clampInt(cfg.restSec, 0, 3600, 0);
  const times = clampInt(cfg.times, 1, 50, 6);
  steps.push({ kind: 'repeat', times, steps: rest ? [work, { kind: 'rest', sec: rest }] : [work] });
  if (cd) steps.push({ kind: 'cooldown', sec: cd });
  return steps;
}

/** Editor-Werte aus gespeicherten Schritten zurücklesen (Umkehrung von buildCardioSteps). */
export function cardioConfig(steps = []) {
  const rep = steps.find(s => s.kind === 'repeat');
  if (!rep) {
    const w = steps.find(s => s.kind === 'work') || {};
    return { interval: false, durationMin: w.sec ? Math.round(w.sec / 60) : '', distanceKm: w.m ? Math.round(w.m / 10) / 100 : '', target: w.target || '' };
  }
  const work = rep.steps.find(s => s.kind === 'work') || {}, rest = rep.steps.find(s => s.kind === 'rest');
  return {
    interval: true, times: rep.times, workSec: work.sec || '', workM: work.m || '', restSec: rest?.sec || 0, target: work.target || '',
    warmupMin: Math.round((steps.find(s => s.kind === 'warmup')?.sec || 0) / 60), cooldownMin: Math.round((steps.find(s => s.kind === 'cooldown')?.sec || 0) / 60)
  };
}

const KIND_LABEL = { warmup: 'Aufwärmen', work: 'Belastung', rest: 'Pause', cooldown: 'Abwärmen' };
/** Schritte (mit Wiederholungsblöcken) in eine flache Phasenliste für den Timer auflösen. */
export function expandSteps(steps = [], { steadyLabel = 'Training' } = {}) {
  const out = [];
  const interval = steps.some(s => s.kind === 'repeat');
  const push = (s, round = 0, rounds = 0) => out.push({
    kind: s.kind, sec: s.sec ? Math.round(s.sec) : null, m: s.m ? Math.round(s.m) : null, target: s.target || '',
    label: s.kind === 'work' && !interval ? steadyLabel : (KIND_LABEL[s.kind] || s.kind), round, rounds
  });
  for (const s of steps) {
    if (s.kind === 'repeat') {
      const times = clampInt(s.times, 1, 50, 1);
      for (let r = 1; r <= times; r++) for (const x of s.steps || []) { if (x.kind === 'rest' && r === times) continue; push(x, r, times); }
    } else if (KIND_LABEL[s.kind]) push(s);
  }
  return out;
}

/** Bekannte Gesamtdauer der Phasen in Sekunden; distanzbasierte Phasen zählen nicht mit (→ partial). */
export function stepsDuration(steps = []) {
  const ph = expandSteps(steps);
  return { sec: ph.reduce((a, p) => a + (p.sec || 0), 0), m: ph.reduce((a, p) => a + (p.m || 0), 0), partial: ph.some(p => !p.sec) };
}

const fmtMin = sec => { const m = Math.round(sec / 60); return m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}` : `${m} min`; };
const fmtKm = m => m >= 1000 ? `${(Math.round(m / 100) / 10).toString().replace('.', ',')} km` : `${m} m`;
const fmtSec = s => s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} min` : `${s} s`;

/** Kurzbeschreibung einer Vorlage für Listen: „6 Übungen“, „Intervall · 6 × 3:00 min · 45 min“, „Dauer · 10 km“. */
export function templateSummary(t) {
  if (!isCardioTemplate(t)) {
    const n = (t?.exercises || []).length;
    const sets = (t?.exercises || []).reduce((a, e) => a + (e.sets || []).filter(s => s.type !== 'warmup').length, 0);
    return `${n} ${n === 1 ? 'Übung' : 'Übungen'}${sets ? ` · ${sets} Sätze` : ''}`;
  }
  const steps = t.steps || [];
  const rep = steps.find(s => s.kind === 'repeat');
  const d = stepsDuration(steps);
  const total = [d.sec ? `${d.partial ? 'mind. ' : ''}${fmtMin(d.sec)}` : '', d.m ? fmtKm(d.m) : ''].filter(Boolean).join(' · ');
  if (rep) {
    const w = (rep.steps || []).find(s => s.kind === 'work') || {};
    return `Intervall · ${rep.times} × ${w.m ? fmtKm(w.m) : fmtSec(w.sec || 0)}${total ? ` · ${total}` : ''}`;
  }
  return `Gleichmäßig${total ? ` · ${total}` : ''}`;
}

/** Sortierung der Workout-Liste: 'date' = zuletzt geändert zuerst, 'name' = alphabetisch. */
export function sortTemplates(list, by = 'date') {
  const arr = [...(list || [])];
  if (by === 'name') return arr.sort((a, b) => String(a.title || '').localeCompare(String(b.title || ''), 'de'));
  return arr.sort((a, b) => String(b.updated_at || b.created_at || '').localeCompare(String(a.updated_at || a.created_at || '')) || String(a.title || '').localeCompare(String(b.title || ''), 'de'));
}

/** Kopie einer Vorlage mit neuer ID und „(Kopie)“ im Namen. */
export function duplicateTemplate(t, newId, now = new Date().toISOString()) {
  const c = JSON.parse(JSON.stringify(t));
  c.id = newId; c.title = `${t.title || 'Workout'} (Kopie)`.slice(0, 80); c.created_at = now; c.updated_at = now;
  return c;
}

// ------------------------------------------------------------------ Statistik
const DAY = 86400000;
const dayNum = d => Math.floor(Date.parse(`${d}T12:00:00Z`) / DAY);

/** Lieblingsübungen in einem Zeitraum [from, to] (YYYY-MM-DD, inkl.): nach Anzahl abgeschlossener Arbeitssätze. */
export function favoriteExercises(sessions, { from = null, to = null, limit = 5 } = {}) {
  const cnt = new Map();
  for (const s of sessions || []) {
    if (s.status !== 'done' || !s.date) continue;
    if (from && s.date < from) continue;
    if (to && s.date > to) continue;
    const seen = new Set();
    for (const e of s.exercises || []) {
      const n = (e.sets || []).filter(x => x.done && x.type !== 'warmup').length;
      if (!n) continue;
      const c = cnt.get(e.variant_id) || { variant_id: e.variant_id, sets: 0, sessions: 0, last: '' };
      c.sets += n; if (!seen.has(e.variant_id)) { c.sessions++; seen.add(e.variant_id); }
      if (s.date > c.last) c.last = s.date;
      cnt.set(e.variant_id, c);
    }
  }
  return [...cnt.values()].sort((a, b) => b.sets - a.sets || b.sessions - a.sessions || b.last.localeCompare(a.last)).slice(0, limit);
}

const shift = (date, days) => { const t = new Date(Date.parse(`${date}T12:00:00Z`) + days * DAY); return t.toISOString().slice(0, 10); };

/** Zeiträume für „Lieblingsübung“: letzte 30 Tage, 3 / 6 Monate, 1 Jahr und das Fenster „vor einem halben Jahr“. */
export function favoritePeriods(today) {
  return [
    { key: '30d', label: 'Letzte 30 Tage', from: shift(today, -29), to: today },
    { key: '3m', label: 'Letzte 3 Monate', from: shift(today, -90), to: today },
    { key: '6m', label: 'Letzte 6 Monate', from: shift(today, -182), to: today },
    { key: '1y', label: 'Letztes Jahr', from: shift(today, -364), to: today },
    { key: 'ago6m', label: 'Vor einem halben Jahr', from: shift(today, -197), to: shift(today, -168) }
  ];
}

const epley = (w, r) => (w > 0 && r >= 1 && r <= 12) ? (r === 1 ? w : w * (1 + r / 30)) : null;
/** Verlauf einer Übung: je Einheit Höchstlast, bestes geschätztes 1RM (Epley, 1–12 Wdh.), max. Wdh. und Arbeitssätze. */
export function exerciseProgress(sessions, variantId) {
  const out = [];
  const list = (sessions || []).filter(s => s.status === 'done').sort((a, b) => String(a.started_at || a.date).localeCompare(String(b.started_at || b.date)));
  for (const s of list) {
    const sets = (s.exercises || []).filter(e => e.variant_id === variantId).flatMap(e => e.sets || []).filter(x => x.done && x.type !== 'warmup' && x.type !== 'failed');
    if (!sets.length) continue;
    const maxKg = Math.max(0, ...sets.map(x => x.weight_kg || 0));
    const e1 = Math.max(0, ...sets.map(x => epley(x.weight_kg, x.reps) || 0));
    out.push({ date: s.date, session_id: s.id, max_kg: maxKg || null, e1rm: e1 ? Math.round(e1 * 10) / 10 : null, max_reps: Math.max(0, ...sets.map(x => x.reps || 0)) || null, sets: sets.length });
  }
  return out;
}

/** Wochenwerte einer Ausdauer-Sportart: Distanz, Zeit, Anzahl je Kalenderwoche (Montag) der letzten n Wochen. */
export function cardioWeekly(acts, { weeks = 8, today }) {
  const t = Date.parse(`${today}T12:00:00Z`);
  const dow = (new Date(t).getUTCDay() + 6) % 7;
  const monday = new Date(t - dow * DAY).toISOString().slice(0, 10);
  const out = [];
  for (let i = weeks - 1; i >= 0; i--) {
    const ws = shift(monday, -7 * i), we = shift(ws, 7);
    const xs = (acts || []).filter(a => a.date >= ws && a.date < we);
    out.push({ week: ws, n: xs.length, dist_m: xs.reduce((s, a) => s + (a.distance_m || 0), 0), sec: xs.reduce((s, a) => s + (a.duration_sec || 0), 0) });
  }
  return out;
}

/** Bestwerte einer Ausdauer-Sportart: schnellste Pace (s/km, ab 1 km), höchstes Ø-Tempo (km/h), längste Distanz, längste Dauer. */
export function cardioBests(acts) {
  let pace = null, speed = null, dist = null, dur = null;
  for (const a of acts || []) {
    if (a.distance_m >= 1000 && a.duration_sec > 0) {
      const p = a.duration_sec / (a.distance_m / 1000);
      if (p >= 60 && (!pace || p < pace.value)) pace = { value: p, id: a.id, date: a.date };
      const v = a.distance_m / a.duration_sec * 3.6;
      if (v <= 120 && (!speed || v > speed.value)) speed = { value: v, id: a.id, date: a.date };
    }
    if (a.distance_m > 0 && (!dist || a.distance_m > dist.value)) dist = { value: a.distance_m, id: a.id, date: a.date };
    if (a.duration_sec > 0 && (!dur || a.duration_sec > dur.value)) dur = { value: a.duration_sec, id: a.id, date: a.date };
  }
  return { pace, speed, dist, dur };
}

/** Kurzzeile der besten Sätze einer Übung in einer Einheit: „3 × 8 · 60 kg“ bzw. „3 Sätze · 12 Wdh.“. */
export function bestSetsLine(ex) {
  const sets = (ex?.sets || []).filter(x => x.done && x.type !== 'warmup');
  if (!sets.length) return '';
  const maxKg = Math.max(0, ...sets.map(x => x.weight_kg || 0));
  const top = sets.filter(x => (x.weight_kg || 0) === maxKg);
  const reps = top.map(x => x.reps).filter(Boolean);
  const kg = maxKg ? ` · ${String(Math.round(maxKg * 100) / 100).replace('.', ',')} kg` : '';
  if (sets.some(x => x.sec != null && x.reps == null)) return `${sets.length} × ${Math.max(...sets.map(x => x.sec || 0))} s${kg}`;
  return `${sets.length} ${sets.length === 1 ? 'Satz' : 'Sätze'} · ${reps.length ? `${Math.max(...reps)} Wdh.` : '–'}${kg}`;
}

/** Zusammenfassung für die Sportart-Kachel: Anzahl Workouts und letzte Einheit (Datum). */
export function sportTileInfo(key, { templates = [], sessions = [], activities = [], byId = null }) {
  const sp = sportInfo(key);
  const n = templates.filter(t => templateSport(t) === key).length;
  let last = '';
  if (key === 'strength' || key === 'yoga') for (const s of sessions) if (s.status === 'done' && sportOfSession(s, byId) === key && s.date > last) last = s.date;
  if (sp.mode === 'cardio') for (const a of activities) if (sportOfActivity(a) === key && a.date > last) last = a.date;
  return { workouts: n, last: last || null };
}

export { dayNum };
