// Auswertungen aus dem echten Trainingsprotokoll: Balance-Check, Plateau-Erkennung, Kraftziel-Prognose,
// Monatsziele und Skill-Nachweise. Rein und deterministisch (in Node testbar). Hinweise, keine Diagnosen:
// Bei zu wenig Daten gibt es keine Aussage statt einer erfundenen.

import { addDays, daysBetween, hash, round, clamp, startOfWeek, localDate } from './util.js';
import { isWork, isComparableWork, e1rm } from './stats.js';

export const INSIGHTS_VERSION = 'insights-1.0';

const PUSH = new Set(['push_h', 'push_v', 'fly']);
const PULL = new Set(['pull_h', 'pull_v']);
const UPPER = new Set(['push_h', 'push_v', 'fly', 'pull_h', 'pull_v', 'shoulder_iso', 'elbow_flex', 'elbow_ext', 'wrist']);
const LOWER = new Set(['squat', 'hinge', 'lunge', 'knee_ext', 'knee_flex', 'hip_ext', 'hip_abd', 'hip_add', 'calf']);
const CORE = new Set(['core_flex', 'anti_extension', 'anti_lateral', 'anti_rotation', 'rotation']);
const LOADED = new Set(['total', 'per_dumbbell', 'per_side', 'machine_stack', 'cable_stack', 'bodyweight_plus', 'band']);

const done = sessions => sessions.filter(s => s.status === 'done').sort((a, b) => (a.started_at || '').localeCompare(b.started_at || ''));
const inWindow = (s, from, to) => s.date >= from && s.date <= to;

// ------------------------------------------------------------------ Balance-Check
/**
 * Verhältnis der Arbeitssätze Drücken/Ziehen, Oberkörper/Beine, Rumpf in einem Zeitfenster.
 * Hinweise nur bei deutlicher Schieflage und genug Daten (≥ 4 Einheiten, ≥ 24 Arbeitssätze).
 */
export function balanceCheck(sessions, byId, { today = localDate(), days = 28, activities = [] } = {}) {
  const from = addDays(today, -(days - 1));
  const list = done(sessions).filter(s => inWindow(s, from, today));
  const c = { push: 0, pull: 0, upper: 0, lower: 0, core: 0, total: 0 };
  for (const s of list) for (const ex of s.exercises || []) {
    const v = byId.get(ex.variant_id); if (!v) continue;
    const n = (ex.sets || []).filter(isWork).length; if (!n) continue;
    c.total += n;
    if (PUSH.has(v.pattern)) c.push += n;
    if (PULL.has(v.pattern)) c.pull += n;
    if (UPPER.has(v.pattern)) c.upper += n;
    if (LOWER.has(v.pattern)) c.lower += n;
    if (CORE.has(v.pattern)) c.core += n;
  }
  const enough = list.length >= 4 && c.total >= 24;
  const hints = [];
  if (enough) {
    if (c.push >= 8 && c.pull < c.push * 0.6) {
      hints.push({ id: 'push_pull', kind: 'pull', title: 'Mehr Drücken als Ziehen',
        text: `In den letzten ${days} Tagen: ${c.push} Drück- und ${c.pull} Zugsätze. Ein ausgeglichenes Verhältnis entlastet die Schultern und verbessert die Haltung.`,
        tip: 'Ergänze Ruder- oder Klimmzugvarianten, bis du ungefähr gleich viele Sätze ziehst wie drückst.', patterns: ['pull_h', 'pull_v'] });
    } else if (c.pull >= 8 && c.push < c.pull * 0.6) {
      hints.push({ id: 'pull_push', kind: 'push', title: 'Mehr Ziehen als Drücken',
        text: `In den letzten ${days} Tagen: ${c.pull} Zug- und ${c.push} Drücksätze.`,
        tip: 'Für eine runde Entwicklung ein paar Sätze Bankdrücken, Liegestütze oder Schulterdrücken einplanen.', patterns: ['push_h', 'push_v'] });
    }
    const ul = c.upper + c.lower;
    if (ul >= 20 && c.lower < ul * 0.2) {
      const endu = activities.filter(a => a.date >= from && a.date <= today && ['run', 'bike', 'walk', 'row'].includes(a.sport)).length;
      hints.push({ id: 'legs', kind: 'lower', title: 'Die Beine kommen zu kurz',
        text: `Nur ${c.lower} von ${ul} Kraftsätzen waren für Beine und Hüfte.${endu ? ' Laufen oder Radfahren trainiert die Beine mit, ersetzt aber kein Krafttraining.' : ''}`,
        tip: 'Eine Kniebeuge- oder Ausfallschritt-Übung und eine Hüftübung (z. B. Kreuzheben, Hip Thrust) pro Woche schließen die Lücke.', patterns: ['squat', 'hinge', 'lunge'] });
    } else if (ul >= 20 && c.upper < ul * 0.2) {
      hints.push({ id: 'upper', kind: 'upper', title: 'Der Oberkörper kommt zu kurz',
        text: `Nur ${c.upper} von ${ul} Kraftsätzen waren für den Oberkörper.`,
        tip: 'Je eine Drück- und eine Zugübung pro Woche reichen für den Anfang.', patterns: ['push_h', 'pull_h'] });
    }
    if (c.total >= 40 && c.core < 3) {
      hints.push({ id: 'core', kind: 'core', title: 'Rumpf kaum direkt trainiert',
        text: `${c.core} von ${c.total} Arbeitssätzen waren Rumpfübungen.`,
        tip: 'Zwei bis drei Sätze Plank, Dead Bug oder Pallof Press am Ende einer Einheit genügen.', patterns: ['anti_extension', 'anti_rotation'] });
    }
  }
  return { version: INSIGHTS_VERSION, from, to: today, days, sessions: list.length, counts: c, enough, hints };
}

// ------------------------------------------------------------------ Plateau-Erkennung
/** Leistungswert eines Satzes für den Vergleich derselben Übung über die Zeit. */
export function setPerformance(set, v) {
  if (!isComparableWork(set)) return null;
  if (v?.log_type === 'time' || v?.log_type === 'weight_time') return set.sec > 0 ? set.sec + (set.weight_kg || 0) : null;
  if (set.weight_kg > 0 && LOADED.has(v?.load_basis)) return set.reps > 0 ? set.weight_kg * (1 + set.reps / 30) : null;
  return set.reps > 0 && !LOADED.has(v?.load_basis) ? set.reps : null;
}

/** Bester Leistungswert je Einheit für eine Variante, chronologisch. */
export function performanceSeries(variantId, sessions, byId) {
  const v = byId.get(variantId);
  const out = [];
  for (const s of done(sessions)) {
    const ex = (s.exercises || []).filter(e => e.variant_id === variantId);
    let best = null, reps = [];
    for (const e of ex) for (const set of e.sets || []) {
      const p = setPerformance(set, v); if (p == null) continue;
      if (best == null || p > best) best = p;
      if (set.reps > 0) reps.push(set.reps);
    }
    if (best != null) out.push({ date: s.date, value: best, reps });
  }
  return out;
}

/**
 * „Seit X Wochen kein Fortschritt“: letzter Fortschritt (> 1 % über allem davor) liegt ≥ 4 Wochen zurück,
 * seitdem ≥ 3 Einheiten mit der Übung, zuletzt vor ≤ 14 Tagen trainiert. Mit konkreten Vorschlägen.
 */
export function detectPlateaus(sessions, byId, { today = localDate(), minWeeks = 4, catalog = null, substitutesFn = null, limit = 3 } = {}) {
  const ids = new Set();
  for (const s of done(sessions)) for (const e of s.exercises || []) ids.add(e.variant_id);
  const out = [];
  for (const id of ids) {
    const v = byId.get(id);
    if (!v || v.pattern === 'mobility' || v.pattern === 'conditioning' || v.pattern === 'locomotion') continue;
    const series = performanceSeries(id, sessions, byId);
    if (series.length < 4) continue;
    let runMax = -Infinity, lastProgress = series[0].date;
    for (const p of series) { if (p.value > runMax * 1.01) lastProgress = p.date; runMax = Math.max(runMax, p.value); }
    const since = series.filter(p => p.date > lastProgress);
    const daysSince = daysBetween(lastProgress, today);
    const lastDate = series[series.length - 1].date;
    if (daysSince < minWeeks * 7 || since.length < 3 || daysBetween(lastDate, today) > 14) continue;
    const weeks = Math.floor(daysSince / 7);
    const recentReps = since.flatMap(p => p.reps).sort((a, b) => a - b);
    const med = recentReps.length ? recentReps[Math.floor(recentReps.length / 2)] : null;
    const tips = [];
    if (v.log_type === 'weight_reps') {
      if (med != null && med <= 6) tips.push('Wechsle für 3–4 Wochen in den Bereich 8–12 Wiederholungen und steigere dort.');
      else if (med != null && med >= 10) tips.push('Probiere 3–4 Wochen etwas schwerer im Bereich 4–6 Wiederholungen.');
      else tips.push('Wechsle den Wiederholungsbereich für 3–4 Wochen (z. B. 4–6 oder 10–12).');
    } else tips.push('Steigere die Schwierigkeit über eine schwerere Variante statt über immer mehr Wiederholungen.');
    if (weeks >= 6) tips.push('Plane eine Entlastungswoche: ~10 % weniger Gewicht und ein Satz weniger, danach neu anlaufen.');
    let alt = [];
    if (catalog && substitutesFn) {
      alt = substitutesFn(v, catalog).filter(x => byId.get(x.id)?.pattern === v.pattern && byId.get(x.id)?.family !== v.family).slice(0, 2).map(x => x.id);
      if (alt.length) tips.push(`Oder eine verwandte Variante für einige Wochen, z. B. ${alt.map(a => byId.get(a).name).join(' oder ')}.`);
    }
    tips.push('Auch Schlaf, Essen und Stress beeinflussen den Fortschritt.');
    out.push({ variant_id: id, weeks, since: lastProgress, sessionsSince: since.length, best: round(runMax, 1), metric: v.log_type === 'weight_reps' && LOADED.has(v.load_basis) ? 'e1rm' : v.log_type === 'time' ? 'sec' : 'reps', tips, alternatives: alt });
  }
  return out.sort((a, b) => b.weeks - a.weeks).slice(0, limit);
}

// ------------------------------------------------------------------ Kraftziele
/** Last für n Wiederholungen bei gegebenem geschätzten 1RM (Epley umgestellt), auf 2,5 kg gerundet. */
export function weightForReps(oneRm, reps, step = 2.5) {
  if (!(oneRm > 0)) return null;
  const w = reps <= 1 ? oneRm : oneRm / (1 + reps / 30);
  return Math.max(step, Math.round(w / step) * step);
}

function linreg(points) {
  const n = points.length; if (n < 2) return null;
  const mx = points.reduce((a, p) => a + p.x, 0) / n, my = points.reduce((a, p) => a + p.y, 0) / n;
  let num = 0, den = 0;
  for (const p of points) { num += (p.x - mx) * (p.y - my); den += (p.x - mx) ** 2; }
  if (!den) return null;
  const slope = num / den;
  return { slope, intercept: my - slope * mx };
}

/**
 * Prognose für ein Kraftziel { variant_id, target_kg, target_reps = 1, deadline } aus dem e1RM-Verlauf.
 * Trend nur bei ≥ 3 Einheiten über ≥ 14 Tage in den letzten 12 Wochen; sonst ehrlich „zu wenig Daten“.
 * Die Steigung kommt aus den letzten 6 Wochen, wenn dort genug Punkte liegen (sonst 12 Wochen).
 */
export function goalForecast(goal, sessions, byId, { today = localDate() } = {}) {
  const v = byId.get(goal.variant_id);
  const reps = Math.max(1, Math.min(12, goal.target_reps || 1));
  const targetE = reps === 1 ? goal.target_kg : goal.target_kg * (1 + reps / 30);
  const pts = [];
  let achieved = null;
  for (const s of done(sessions)) for (const ex of s.exercises || []) {
    if (ex.variant_id !== goal.variant_id) continue;
    let best = null;
    for (const set of ex.sets || []) {
      if (!isComparableWork(set) || !(set.weight_kg > 0)) continue;
      if (!achieved && set.weight_kg >= goal.target_kg && set.reps >= reps) achieved = { date: s.date, weight_kg: set.weight_kg, reps: set.reps };
      const e = e1rm(set.weight_kg, set.reps); if (e && (best == null || e > best)) best = e;
    }
    if (best != null) pts.push({ date: s.date, e1rm: round(best, 1) });
  }
  const weeksLeft = daysBetween(today, goal.deadline) / 7;
  const base = { version: INSIGHTS_VERSION, variant: v?.name || goal.variant_id, targetE1rm: round(targetE, 1), points: pts, weeksLeft: round(weeksLeft, 1) };
  if (achieved) return { ...base, status: 'achieved', achieved, current: pts.length ? Math.max(...pts.map(p => p.e1rm)) : null };
  if (!pts.length) return { ...base, status: 'no_data', current: null, milestones: [] };
  const recentFrom = addDays(today, -84);
  const recent = pts.filter(p => p.date >= recentFrom);
  const last4 = pts.filter(p => p.date >= addDays(today, -28));
  const current = round(Math.max(...(last4.length ? last4 : pts.slice(-1)).map(p => p.e1rm)), 1);
  const gap = round(targetE - current, 1);
  const milestones = [];
  if (weeksLeft > 0 && gap > 0) {
    const n = clamp(Math.round(weeksLeft / 4), 1, 6);
    for (let i = 1; i <= n; i++) {
      const e = current + gap * i / n;
      milestones.push({ date: addDays(today, Math.round(weeksLeft * 7 * i / n)), e1rm: round(e, 1), example: { weight_kg: weightForReps(e, i === n ? reps : 5), reps: i === n ? reps : 5 } });
    }
  }
  const needPerWeek = weeksLeft > 0 ? gap / weeksLeft : null;
  const pctPerWeek = needPerWeek != null && current > 0 ? needPerWeek / current * 100 : null;
  const pace = pctPerWeek == null ? null : pctPerWeek > 2 ? 'very_ambitious' : pctPerWeek > 1 ? 'ambitious' : 'realistic';
  const span = recent.length ? daysBetween(recent[0].date, recent[recent.length - 1].date) : 0;
  if (weeksLeft <= 0) return { ...base, status: 'expired', current, gap, milestones: [], pace: null };
  if (recent.length < 3 || span < 14) return { ...base, status: 'too_little', current, gap, milestones, needPerWeek: needPerWeek != null ? round(needPerWeek, 2) : null, pace };
  // Trend bevorzugt aus den letzten 6 Wochen (reagiert auf frische Stagnation), sonst aus 12 Wochen
  const last6 = recent.filter(p => p.date >= addDays(today, -42));
  const fitPts = last6.length >= 3 && daysBetween(last6[0].date, last6[last6.length - 1].date) >= 14 ? last6 : recent;
  const fit = linreg(fitPts.map(p => ({ x: daysBetween(recentFrom, p.date), y: p.e1rm })));
  const slopeW = fit ? fit.slope * 7 : 0;
  if (!(slopeW > 0.05)) return { ...base, status: 'stalled', current, gap, milestones, trendPerWeek: round(slopeW, 2), needPerWeek: round(needPerWeek, 2), pace };
  const etaDays = Math.ceil(gap / (slopeW / 7));
  const eta = addDays(today, etaDays);
  return { ...base, status: eta <= goal.deadline ? 'on_track' : 'behind', current, gap, milestones, trendPerWeek: round(slopeW, 2), needPerWeek: round(needPerWeek, 2), eta, pace };
}

// ------------------------------------------------------------------ Monatsziele
const isMobilitySession = (s, byId) => {
  const ex = (s.exercises || []).filter(e => e.sets?.some(isWork));
  return ex.length > 0 && ex.filter(e => byId.get(e.variant_id)?.pattern === 'mobility').length >= ex.length / 2;
};

/** Kennzahlen eines Monats (YYYY-MM) aus echten Daten. */
export function monthStats(month, sessions, activities, byId) {
  const ds = done(sessions);
  const inM = ds.filter(s => (s.date || '').startsWith(month));
  const before = new Set(ds.filter(s => s.date < `${month}-01`).flatMap(s => (s.exercises || []).filter(e => e.sets?.some(isWork)).map(e => e.variant_id)));
  const newEx = new Set();
  let sets = 0, coreSets = 0, legDays = 0, prs = 0;
  const perWeek = {};
  for (const s of inM) {
    const wk = startOfWeek(s.date); perWeek[wk] = (perWeek[wk] || 0) + 1;
    let legs = false;
    for (const e of s.exercises || []) {
      const v = byId.get(e.variant_id); const n = (e.sets || []).filter(isWork).length; if (!n) continue;
      sets += n;
      if (CORE.has(v?.pattern)) coreSets += n;
      if (LOWER.has(v?.pattern)) legs = true;
      if (!before.has(e.variant_id)) newEx.add(e.variant_id);
    }
    if (legs) legDays++;
    prs += (s.prs || []).length;
  }
  const acts = activities.filter(a => (a.date || '').startsWith(month));
  for (const a of acts) { const wk = startOfWeek(a.date); perWeek[wk] = (perWeek[wk] || 0) + 1; }
  const mobility = inM.filter(s => isMobilitySession(s, byId)).length + acts.filter(a => a.sport === 'yoga').length + inM.filter(s => s.cooldown_done).length;
  return {
    month, sessions: inM.length, activities: acts.length, sets, coreSets, legDays, prs, newExercises: newEx.size, mobility,
    enduranceMin: Math.round(acts.reduce((a, x) => a + (x.duration_sec || 0), 0) / 60),
    activeWeeks: Object.values(perWeek).filter(n => n >= 2).length, weeks: Object.keys(perWeek).length
  };
}

/** Pool wechselnder Monatsziele. Ziele skalieren mit den geplanten Trainingstagen. */
export const MONTH_CHALLENGES = [
  { id: 'sessions', name: n => `${n} Trainings`, desc: 'Abgeschlossene Krafteinheiten in diesem Monat.', target: c => clamp(Math.round(c.daysPerWeek * 4 * 0.75), 4, 20), value: m => m.sessions },
  { id: 'weeks', name: () => 'Jede Woche dabei', desc: 'Wochen mit mindestens zwei Einheiten (Kraft oder Ausdauer).', target: () => 3, value: m => m.activeWeeks },
  { id: 'mobility', name: n => `${n}× Beweglichkeit`, desc: 'Mobility-Einheiten, Cooldowns oder Yoga.', target: () => 4, value: m => m.mobility },
  { id: 'explore', name: n => `${n} neue Übungen`, desc: 'Übungen, die du vorher noch nie protokolliert hast.', target: () => 3, value: m => m.newExercises },
  { id: 'endurance', name: n => `${n} Ausdauer-Minuten`, desc: 'Gesamtdauer deiner Ausdauereinheiten.', target: c => c.endurance ? 240 : 120, value: m => m.enduranceMin, needs: 'endurance' },
  { id: 'sets', name: n => `${n} Arbeitssätze`, desc: 'Abgeschlossene Arbeitssätze (ohne Aufwärmen).', target: c => clamp(Math.round(c.daysPerWeek * 4 * 0.75) * 12, 40, 240), value: m => m.sets },
  { id: 'pr', name: () => 'Neue Bestleistung', desc: 'Mindestens eine neue Bestleistung (Gewicht, e1RM, Wiederholungen oder Volumen).', target: () => 1, value: m => m.prs },
  { id: 'legs', name: n => `${n} Beintage`, desc: 'Einheiten mit mindestens einer Bein- oder Hüftübung.', target: c => clamp(Math.round(c.daysPerWeek * 2), 3, 8), value: m => m.legDays },
  { id: 'core', name: n => `${n} Rumpfsätze`, desc: 'Arbeitssätze für Bauch und Rumpf.', target: () => 20, value: m => m.coreSets }
];

/** Drei Monatsziele, je Monat anders (deterministisch), mit Fortschritt aus echten Daten. */
export function monthlyChallenges(month, stats, { daysPerWeek = 3, endurance = true } = {}) {
  const ctx = { daysPerWeek, endurance };
  const pool = MONTH_CHALLENGES.filter(c => !c.needs || (c.needs === 'endurance' && endurance));
  const first = pool.find(c => c.id === (hash(month) % 2 ? 'sessions' : 'weeks'));
  const rest = pool.filter(c => c !== first && c.id !== 'sessions' && c.id !== 'weeks').sort((a, b) => hash(month + a.id) - hash(month + b.id));
  return [first, ...rest.slice(0, 2)].map(c => {
    const target = c.target(ctx), value = c.value(stats);
    return { id: c.id, name: c.name(target), desc: c.desc, target, value, done: value >= target, progress: Math.min(1, value / target) };
  });
}

// ------------------------------------------------------------------ Skill-Nachweis
/**
 * Hat das Protokoll eine Stufe erfüllt? Kriterium { type:'reps'|'time', value, sets = 1 }:
 * in EINER Einheit mindestens `sets` Arbeitssätze einer der Varianten mit ≥ value Wdh. bzw. Sekunden.
 */
export function stepEvidence(step, sessions) {
  const crit = step.criterion; if (!crit) return null;
  const ids = new Set(step.variants || []);
  for (const s of done(sessions).reverse()) {
    let n = 0;
    for (const e of s.exercises || []) {
      if (!ids.has(e.variant_id)) continue;
      for (const set of e.sets || []) {
        if (!isComparableWork(set) || set.assisted) continue;
        const val = crit.type === 'time' ? set.sec : set.reps;
        if (val >= crit.value) n++;
      }
    }
    if (n >= (crit.sets || 1)) return { date: s.date, session_id: s.id, sets: n };
  }
  return null;
}
