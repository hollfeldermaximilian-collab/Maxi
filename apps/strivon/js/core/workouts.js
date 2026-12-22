// Werkzeuge rund ums Training: Intervall-Timer-Phasen, Überraschungs-Workout, Cooldown, Trainingsorte.
// Rein und deterministisch (Seed), in Node testbar. Nutzt die Regeln der Plan-Engine (Ausrüstung, Ausschlüsse).

import { hash, deepCopy, clamp } from './util.js';
import { variantAllowed, availableEquipment, substitutes, estimateDay, fitToBudget, warmupMinutes, DEFAULT_SETS, EQUIPMENT_PRESETS, LEVEL_SKILL, ON_REQUEST_FAMILIES } from './plan.js';

// ------------------------------------------------------------------ Intervall-Timer
export const TIMER_PRESETS = {
  tabata: { name: 'Tabata', work: 20, rest: 10, rounds: 8, sets: 1, setRest: 60, desc: '20 s Belastung, 10 s Pause, 8 Runden' },
  emom: { name: 'EMOM', every: 60, rounds: 10, desc: 'Jede Minute neu starten – Rest der Minute ist Pause' },
  hiit: { name: 'HIIT', work: 40, rest: 20, rounds: 10, sets: 1, setRest: 60, desc: '40 s Belastung, 20 s Pause, 10 Runden' },
  custom: { name: 'Eigene', work: 30, rest: 15, rounds: 8, sets: 2, setRest: 60, desc: 'Alles frei einstellbar' }
};

/**
 * Phasenliste für den Timer. Jede Phase: { kind: 'prep'|'work'|'rest'|'setrest'|'emom', sec, round, rounds, set, sets, label }.
 * Werte werden auf sinnvolle Grenzen geklemmt; die letzte Pause entfällt.
 */
export function buildIntervals(cfg) {
  const mode = TIMER_PRESETS[cfg.mode] ? cfg.mode : 'custom';
  const p = { ...TIMER_PRESETS[mode], ...cfg };
  const prep = clamp(Math.round(p.prep ?? 10), 0, 60);
  const phases = [];
  if (prep) phases.push({ kind: 'prep', sec: prep, label: 'Bereit machen', round: 0, rounds: 0, set: 1, sets: 1 });
  if (mode === 'emom') {
    const every = clamp(Math.round(p.every || 60), 15, 600), rounds = clamp(Math.round(p.rounds || 10), 1, 60);
    for (let r = 1; r <= rounds; r++) phases.push({ kind: 'emom', sec: every, label: `Minute ${r}`, round: r, rounds, set: 1, sets: 1 });
    return phases;
  }
  const work = clamp(Math.round(p.work), 5, 600), rest = clamp(Math.round(p.rest), 0, 600);
  const rounds = clamp(Math.round(p.rounds), 1, 50), sets = clamp(Math.round(p.sets || 1), 1, 10), setRest = clamp(Math.round(p.setRest ?? 60), 0, 600);
  for (let s = 1; s <= sets; s++) {
    for (let r = 1; r <= rounds; r++) {
      phases.push({ kind: 'work', sec: work, label: 'Belastung', round: r, rounds, set: s, sets });
      const lastOfSet = r === rounds;
      if (!lastOfSet && rest) phases.push({ kind: 'rest', sec: rest, label: 'Pause', round: r, rounds, set: s, sets });
    }
    if (s < sets && setRest) phases.push({ kind: 'setrest', sec: setRest, label: 'Satzpause', round: rounds, rounds, set: s, sets });
  }
  return phases;
}

export function totalSec(phases) { return phases.reduce((a, p) => a + p.sec, 0); }

/** Zustand zu einer verstrichenen Zeit (Sekunden, auch gebrochen). */
export function phaseAt(phases, elapsed) {
  let t = 0;
  for (let i = 0; i < phases.length; i++) {
    const p = phases[i];
    if (elapsed < t + p.sec) return { index: i, phase: p, remaining: t + p.sec - elapsed, inPhase: elapsed - t, done: false };
    t += p.sec;
  }
  return { index: phases.length, phase: null, remaining: 0, inPhase: 0, done: true };
}

/** Nur die Belastungszeit (für das Speichern als Aktivität). */
export function workSec(phases) { return phases.filter(p => p.kind === 'work' || p.kind === 'emom').reduce((a, p) => a + p.sec, 0); }

// ------------------------------------------------------------------ Überraschungs-Workout
export const SURPRISE_TARGETS = {
  full: { name: 'Ganzkörper', slots: [['squat', 'lunge'], ['push_h', 'push_v'], ['pull_h', 'pull_v'], ['hinge', 'hip_ext'], ['anti_extension', 'core_flex', 'anti_rotation'], ['push_v', 'push_h'], ['pull_v', 'pull_h'], ['lunge', 'squat']] },
  upper: { name: 'Oberkörper', slots: [['push_h'], ['pull_v', 'pull_h'], ['push_v'], ['pull_h', 'pull_v'], ['shoulder_iso'], ['elbow_flex'], ['elbow_ext'], ['fly']] },
  lower: { name: 'Beine & Po', slots: [['squat'], ['hinge'], ['lunge'], ['hip_ext'], ['knee_flex'], ['knee_ext'], ['calf'], ['hip_abd']] },
  push: { name: 'Push', slots: [['push_h'], ['push_v'], ['fly', 'push_h'], ['shoulder_iso'], ['elbow_ext'], ['elbow_ext']] },
  pull: { name: 'Pull', slots: [['pull_v'], ['pull_h'], ['pull_h', 'pull_v'], ['shoulder_iso'], ['elbow_flex'], ['elbow_flex']] },
  chest: { name: 'Brust', m: 'chest', slots: [['push_h'], ['push_h'], ['fly'], ['push_h', 'fly'], ['elbow_ext']] },
  back: { name: 'Rücken', m: 'back', slots: [['pull_v'], ['pull_h'], ['pull_h', 'pull_v'], ['hinge', 'hip_ext'], ['elbow_flex']] },
  shoulders: { name: 'Schultern', m: 'shoulders', slots: [['push_v'], ['shoulder_iso'], ['shoulder_iso'], ['pull_h', 'shoulder_iso'], ['push_v', 'shoulder_iso']] },
  arms: { name: 'Arme', slots: [['elbow_flex'], ['elbow_ext'], ['elbow_flex'], ['elbow_ext'], ['wrist', 'carry']] },
  glutes: { name: 'Po', m: 'glutes', slots: [['hip_ext'], ['hinge'], ['lunge'], ['hip_abd'], ['hip_ext', 'squat']] },
  core: { name: 'Rumpf', slots: [['anti_extension'], ['core_flex'], ['anti_rotation'], ['anti_lateral'], ['core_flex', 'rotation'], ['anti_extension']] }
};
const STRENGTH_LOGS = new Set(['weight_reps', 'reps', 'time', 'weight_time']);
const NON_STRENGTH = new Set(['mobility', 'conditioning', 'locomotion']);

function schemeSurprise(v, first, minutes) {
  const tiny = minutes <= 15, short = minutes <= 20;
  const n = DEFAULT_SETS; // wie überall: standardmäßig 2 Arbeitssätze
  if (v.log_type === 'time' || v.log_type === 'weight_time') return Array.from({ length: n }, () => ({ type: 'work', reps: tiny ? [20, 30] : [30, 45], rest: tiny ? 20 : 45, unit: 'sec' }));
  const reps = v.log_type === 'reps' ? [8, 15] : first && v.compound ? [6, 10] : v.compound ? [8, 12] : [10, 15];
  const rest = tiny ? 30 : short ? (v.compound ? 75 : 45) : first && v.compound ? 120 : v.compound ? 90 : 60;
  return Array.from({ length: n }, () => ({ type: 'work', reps, rest, unit: 'reps' }));
}

/**
 * Überraschungs-Workout: Zeit + Ziel → ein Trainingstag mit Übungen aus dem Katalog,
 * passend zu Ausrüstung, Erfahrung und Ausschlüssen. Gleicher Seed → gleiches Ergebnis.
 * @returns {{ day, notes: string[] }}
 */
export function surpriseWorkout({ minutes = 30, target = 'full', catalog, equipment = null, profile = {}, seed = 'x', known = new Set() }) {
  const T = SURPRISE_TARGETS[target] || SURPRISE_TARGETS.full;
  const byId = new Map(catalog.map(v => [v.id, v]));
  minutes = clamp(Math.round(minutes), 10, 120);
  const level = profile.experience || 'beginner';
  const ctx = {
    eq: equipment ? new Set([...equipment, 'bodyweight']) : availableEquipment(profile), exclude: new Set(profile.exclude || []),
    maxSkill: LEVEL_SKILL[level] || 1, avoid: profile.avoid || []
  };
  const used = new Set(), families = new Set();
  const day = { id: `x-surprise-${hash(seed) % 100000}`, weekday: null, type: 'strength', title: `Überraschung: ${T.name}`, budget_min: minutes, warmup_min: warmupMinutes(minutes), exercises: [], notes: [], source: 'surprise' };
  const notes = [];
  for (let i = 0; i < T.slots.length; i++) {
    const pats = T.slots[i];
    const cands = catalog.filter(v => pats.includes(v.pattern) && !NON_STRENGTH.has(v.pattern) && STRENGTH_LOGS.has(v.log_type)
      && variantAllowed(v, ctx) && !ON_REQUEST_FAMILIES.has(v.family) && !used.has(v.id) && !families.has(v.family)
      && (!T.m || (v.muscles?.primary || []).includes(T.m) || (T.m === 'back' && v.pattern === 'hinge')));
    if (!cands.length) continue;
    const scored = cands.map(v => {
      let s = 0;
      if (i === 0) s += v.compound ? 3 : -2;
      if (known.has(v.id)) s += 1.5;
      if ((v.skill || 1) === 1 && level === 'beginner') s += 1;
      s += (hash(v.id + seed) % 1000) / 250; // Zufallsanteil bis 4 Punkte: echte Überraschung, aber reproduzierbar
      return { v, s };
    }).sort((a, b) => b.s - a.s);
    const v = scored[0].v;
    const pe = { variant_id: v.id, priority: i === 0 ? 'main' : 'core', reason: `Überraschung · ${T.name}`, sets: schemeSurprise(v, i === 0, minutes), alternatives: scored.slice(1, 4).map(x => x.v.id) };
    day.exercises.push(pe);
    // Passt die Übung nicht mehr ins Zeitbudget, nächsten Slot versuchen (evtl. kürzere Übung)
    if (estimateDay(day, byId) > minutes * 60 && day.exercises.length > 1) { day.exercises.pop(); continue; }
    used.add(v.id); families.add(v.family);
  }
  if (!day.exercises.length) { notes.push('Mit deiner Ausrüstung an diesem Ort gibt es dafür keine passende Übung.'); return { day, notes }; }
  fitToBudget(day, byId, notes);
  day.est_min = Math.round(estimateDay(day, byId) / 60);
  return { day, notes };
}

// ------------------------------------------------------------------ Cooldown
const DYNAMIC = /cars$|_swing|circles|inchworm|balance|reach|wall_slide|wall_angel|german_hang|worlds_greatest|shoulder_pass/;
/**
 * Cooldown passend zu den trainierten Muskeln (Arbeitssätze je Muskel). Statische Dehnungen bevorzugt,
 * einseitige Übungen pro Seite. Ohne Muskeldaten: allgemeiner Cooldown (Rücken, Beinrückseite, Hüfte, Brust).
 * @returns {{ items: {variant_id, sec, sides}[], total, muscles: string[] }}
 */
export function cooldownPlan(muscleSets, catalog, { equipment = ['bodyweight'], minutes = 6, sec = 30 } = {}) {
  const ctx = { eq: new Set([...equipment, 'bodyweight']), exclude: new Set(), maxSkill: 2, avoid: [] };
  const mob = catalog.filter(v => v.pattern === 'mobility' && v.log_type === 'time' && variantAllowed(v, ctx) && !DYNAMIC.test(v.id));
  let muscles = Object.entries(muscleSets || {}).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]).map(([m]) => m);
  if (!muscles.length) muscles = ['back', 'hamstrings', 'quads', 'chest', 'glutes'];
  const budget = minutes * 60;
  const items = [], used = new Set();
  let total = 0;
  const pick = m => mob.filter(v => (v.muscles?.primary || []).includes(m) && !used.has(v.id))
    .sort((a, b) => (b.id.startsWith('stretch_') - a.id.startsWith('stretch_')) || (a.skill || 1) - (b.skill || 1) || a.id.localeCompare(b.id))[0];
  for (let pass = 0; pass < 2 && total < budget; pass++) {
    for (const m of muscles.slice(0, 6)) {
      const v = pick(m); if (!v) continue;
      const sides = v.laterality === 'unilateral' ? 2 : 1;
      if (total + sec * sides > budget + 15 && items.length >= 3) break;
      items.push({ variant_id: v.id, sec, sides, muscle: m }); used.add(v.id); total += sec * sides;
      if (total >= budget) break;
    }
  }
  return { items, total, muscles: muscles.slice(0, 6) };
}

/** Arbeitssätze je Muskel (primär voll, sekundär halb) aus einer Einheit. */
export function musclesOfSession(session, byId) {
  const out = {};
  for (const ex of session?.exercises || []) {
    const v = byId.get(ex.variant_id); if (!v) continue;
    const n = (ex.sets || []).filter(s => s.done && s.type !== 'warmup').length; if (!n) continue;
    for (const m of v.muscles?.primary || []) out[m] = (out[m] || 0) + n;
    for (const m of v.muscles?.secondary || []) out[m] = (out[m] || 0) + n / 2;
  }
  return out;
}

// ------------------------------------------------------------------ Trainingsorte
export const PLACE_ICONS = { gym: 'dumbbell', home: 'home', hotel: 'pin' };
const LOC_TO_PLACE = { gym: 'gym', home: 'home', travel: 'hotel' };

/** Standard-Orte; die Ausrüstung des Profil-Orts wird übernommen. */
export function defaultPlaces(profile = {}) {
  const own = loc => profile.location === loc && profile.equipment?.length ? [...profile.equipment] : [...EQUIPMENT_PRESETS[loc]];
  return [
    { id: 'gym', name: 'Studio', equipment: own('gym') },
    { id: 'home', name: 'Zuhause', equipment: own('home') },
    { id: 'hotel', name: 'Hotel', equipment: own('travel') }
  ];
}

/** Gespeicherte Orte (meta „places“) zusammenführen; aktiver Ort fällt auf den Profil-Ort zurück. */
export function resolvePlaces(stored, profile = {}) {
  const list = stored?.list?.length ? stored.list : defaultPlaces(profile);
  const active = list.find(p => p.id === stored?.active) ? stored.active : (list.find(p => p.id === LOC_TO_PLACE[profile.location])?.id || list[0].id);
  return { list, active, place: list.find(p => p.id === active) };
}

/** Passt eine Variante zur Ausrüstung? */
export function fitsEquipment(v, equipment) {
  const eq = new Set([...(equipment || []), 'bodyweight']);
  return !!v && (v.equipment || []).every(e => eq.has(e));
}

/**
 * Trainingstag an einen Ort anpassen: Übungen ohne passende Ausrüstung werden über die Ersatz-Engine
 * ausgetauscht (gleiches Muster/gleiche Zielmuskeln). Gewichte werden NICHT übertragen.
 * @returns {{ day, changes: {from, to, why}[], dropped: string[] }}
 */
export function adaptDayForPlace(day, catalog, place, profile = {}) {
  const byId = new Map(catalog.map(v => [v.id, v]));
  const d = deepCopy(day);
  const changes = [], dropped = [];
  const eq = place.equipment?.length ? place.equipment : ['bodyweight'];
  const prof = { equipment: eq, experience: profile.experience, exclude: profile.exclude, avoid: profile.avoid };
  const inDay = new Set(d.exercises.map(pe => pe.variant_id));
  d.exercises = d.exercises.flatMap(pe => {
    const v = byId.get(pe.variant_id);
    if (!v || fitsEquipment(v, eq)) return [pe];
    const sub = substitutes(v, catalog, prof, { limit: 6 }).find(x => !inDay.has(x.id));
    if (!sub) { dropped.push(pe.variant_id); return []; }
    const nv = byId.get(sub.id);
    inDay.add(sub.id);
    changes.push({ from: v.id, to: nv.id, why: sub.why });
    const timeLike = nv.log_type === 'time' || nv.log_type === 'weight_time';
    const bw = nv.load_basis === 'bodyweight' || nv.log_type === 'reps' || timeLike;
    const sets = pe.sets.filter(s => !(bw && s.type === 'warmup')).map(s0 => {
      const { weight_kg, target_kg, ...s } = s0; // Gewichte gehören zur alten Übung – nicht übertragen
      if (timeLike && s.unit !== 'sec') return { ...s, unit: 'sec', reps: [30, 45] };
      if (!timeLike && s.unit === 'sec') return { ...s, unit: 'reps', reps: [8, 12] };
      return s;
    });
    return [{ ...pe, variant_id: nv.id, sets, reason: `Ersatz für ${v.name} (${place.name})`, alternatives: [], swapped_for_place: v.id }];
  });
  if (d.type === 'strength' || d.type === 'mobility') d.est_min = Math.round(estimateDay(d, byId) / 60);
  return { day: d, changes, dropped };
}
