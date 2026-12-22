// Plan-Engine (Kap. 15): deterministisch, nachvollziehbar, Zeitbudget als harte Grenze.
// Ausgabe ist strukturiertes JSON mit Tagen, Übungen, Satztypen, Pausen, Begründung.

import { hash, deepCopy, WEEKDAYS_LONG } from './util.js';

export const ENGINE_VERSION = 'plan-1.3';

export const GOALS = {
  strength: 'Kraft', hypertrophy: 'Muskelaufbau', fatloss: 'Abnehmen', endurance: 'Ausdauer', general: 'Allgemeine Fitness', hybrid: 'Hybrid'
};
export const LEVELS = { beginner: 'Einsteiger', intermediate: 'Fortgeschritten', advanced: 'Erfahren' };
export const LEVEL_SKILL = { beginner: 1, intermediate: 2, advanced: 3 };
/** Arbeitssätze je Übung, wenn nichts anderes angegeben ist (Wunsch: standardmäßig 2 statt 3). */
export const DEFAULT_SETS = 2;

export const EQUIPMENT_PRESETS = {
  gym: ['barbell', 'dumbbell', 'kettlebell', 'cable', 'machine', 'smith', 'bench', 'rack', 'pullup_bar', 'dip_bars', 'bands',
    'ez_bar', 'trap_bar', 'landmine', 'rings', 'trx', 'sled', 'rower', 'bike', 'ski_erg', 'box', 'plate', 'ab_wheel',
    'swissball', 'leg_press', 'jump_rope', 'treadmill', 'battle_rope'],
  home: ['dumbbell', 'bench', 'bands'],
  travel: ['bands']
};

export const EQUIPMENT_NAMES = {
  barbell: 'Langhantel', dumbbell: 'Kurzhanteln', kettlebell: 'Kettlebell', cable: 'Kabelzug', machine: 'Maschinen',
  smith: 'Multipresse', bench: 'Hantelbank', rack: 'Rack', pullup_bar: 'Klimmzugstange', dip_bars: 'Dip-Barren', bands: 'Bänder',
  bodyweight: 'Körpergewicht', ez_bar: 'SZ-Stange', trap_bar: 'Trap Bar', landmine: 'Landmine', rings: 'Ringe', trx: 'Schlingentrainer',
  sled: 'Schlitten', rower: 'Rudergerät', bike: 'Ergometer', ski_erg: 'Ski-Erg', box: 'Box', plate: 'Hantelscheibe',
  ab_wheel: 'Ab Wheel', swissball: 'Gymnastikball', leg_press: 'Beinpresse', jump_rope: 'Springseil', treadmill: 'Laufband',
  pool: 'Schwimmbecken', battle_rope: 'Battle Rope'
};

const S = (p, o = {}) => ({ p: [].concat(p), ...o });

// Slot-Vorlagen je Trainingstag. main = Kernübung, opt = streichbar bei Zeitknappheit.
export const TEMPLATES = {
  full_a: { title: 'Ganzkörper A', slots: [S('squat', { main: 1 }), S('push_h'), S(['pull_v', 'pull_h']), S('hinge'), S('push_v', { opt: 1 }), S(['anti_extension', 'core_flex', 'anti_rotation'], { opt: 1 }), S('elbow_flex', { opt: 1 })] },
  full_b: { title: 'Ganzkörper B', slots: [S('hinge', { main: 1 }), S('push_v'), S('pull_h'), S(['lunge', 'squat']), S('push_h', { opt: 1 }), S('elbow_ext', { opt: 1 }), S(['anti_rotation', 'anti_lateral', 'carry'], { opt: 1 })] },
  full_c: { title: 'Ganzkörper C', slots: [S(['squat', 'lunge'], { main: 1 }), S('push_h'), S('pull_v'), S(['hip_ext', 'hinge']), S('shoulder_iso', { opt: 1, m: 'shoulders' }), S('knee_flex', { opt: 1 }), S(['core_flex', 'anti_extension'], { opt: 1 })] },
  upper_a: { title: 'Oberkörper A', slots: [S('push_h', { main: 1 }), S('pull_h'), S('push_v'), S('pull_v'), S('shoulder_iso', { opt: 1, m: 'shoulders' }), S('elbow_flex', { opt: 1 }), S('elbow_ext', { opt: 1 })] },
  upper_b: { title: 'Oberkörper B', slots: [S('pull_v', { main: 1 }), S('push_h'), S('pull_h'), S('push_v'), S('fly', { opt: 1 }), S('elbow_ext', { opt: 1 }), S('elbow_flex', { opt: 1 })] },
  lower_a: { title: 'Unterkörper A', slots: [S('squat', { main: 1 }), S('hinge'), S('lunge'), S('knee_flex', { opt: 1 }), S('calf', { opt: 1 }), S(['anti_extension', 'core_flex'], { opt: 1 })] },
  lower_b: { title: 'Unterkörper B', slots: [S('hinge', { main: 1 }), S('squat'), S('hip_ext'), S('knee_ext', { opt: 1 }), S('calf', { opt: 1 }), S(['anti_rotation', 'anti_lateral'], { opt: 1 })] },
  push: { title: 'Push', slots: [S('push_h', { main: 1 }), S('push_v'), S('push_h'), S('shoulder_iso', { m: 'shoulders' }), S('elbow_ext', { opt: 1 }), S('fly', { opt: 1 })] },
  pull: { title: 'Pull', slots: [S('pull_v', { main: 1 }), S('pull_h'), S(['pull_h', 'fly', 'shoulder_iso'], { m: 'shoulders', opt: 1 }), S('elbow_flex'), S('elbow_flex', { opt: 1 }), S(['wrist', 'carry'], { opt: 1 })] },
  legs: { title: 'Beine', slots: [S('squat', { main: 1 }), S('hinge'), S('lunge'), S('knee_ext', { opt: 1 }), S('knee_flex', { opt: 1 }), S('calf', { opt: 1 }), S(['core_flex', 'anti_extension'], { opt: 1 })] }
};

const FOCUS_SLOT = {
  chest: S(['fly', 'push_h'], { m: 'chest' }), back: S(['pull_h', 'pull_v'], { m: 'back' }), shoulders: S('shoulder_iso', { m: 'shoulders' }),
  biceps: S('elbow_flex', { m: 'biceps' }), triceps: S('elbow_ext', { m: 'triceps' }), forearms: S(['wrist', 'carry'], { m: 'forearms' }),
  core: S(['anti_extension', 'core_flex', 'anti_rotation', 'anti_lateral'], { m: 'core' }), glutes: S(['hip_ext', 'hip_abd'], { m: 'glutes' }),
  quads: S(['knee_ext', 'squat', 'lunge'], { m: 'quads' }), hamstrings: S(['knee_flex', 'hinge'], { m: 'hamstrings' }),
  calves: S('calf', { m: 'calves' }), adductors: S('hip_add', { m: 'adductors' }), abductors: S('hip_abd', { m: 'abductors' }),
  neck: S(['shoulder_iso', 'pull_v', 'pull_h'], { m: 'neck' })
};

const STRENGTH_LOGS = new Set(['weight_reps', 'reps', 'time', 'weight_time']);
const NON_STRENGTH_PATTERNS = new Set(['mobility', 'conditioning', 'locomotion']);

export function availableEquipment(profile) {
  const eq = new Set(profile.equipment && profile.equipment.length ? profile.equipment : EQUIPMENT_PRESETS[profile.location || 'gym']);
  eq.add('bodyweight');
  return eq;
}

// Lasten über Kopf, die nicht über Muster/Animation erkennbar sind (Reißen, Thruster, Turkish Get-up …).
const OVERHEAD_FAMILIES = new Set(['snatch', 'kb_snatch', 'thruster', 'turkish_get_up', 'jerk']);
/** Akrobatische Skills und olympische Lifts: nur im Plan, wenn der Nutzer sie ausdrücklich wünscht. */
export const ON_REQUEST_FAMILIES = new Set(['muscle_up', 'front_lever', 'back_lever', 'planche', 'l_sit', 'human_flag', 'dragon_flag', 'handstand', 'clean', 'snatch', 'jerk']);

// Nutzerdefinierte Einschränkungen ohne Diagnose: werden in harte Ausschlüsse übersetzt.
export const AVOID = {
  overhead: { label: 'Überkopf-Drücken vermeiden', test: v => v.pattern === 'push_v' || v.anim === 'overhead_extension' || v.anim === 'overhead_press' || OVERHEAD_FAMILIES.has(v.family) || (v.pattern !== 'mobility' && /overhead|american|jerk/.test(v.id)) },
  jumping: { label: 'Sprünge vermeiden', test: v => /jump|hop|snatch|clean|jerk|burpee(?!_step)|plank_jack|squat_thrust|sprawl|devil_press|man_maker|double_under|_skip$/.test(v.id) || v.anim === 'kb_swing' },
  spinal: { label: 'Schwere Langhantel-Rückenlast vermeiden', test: v => v.implement === 'barbell' && ['squat', 'hinge'].includes(v.pattern) },
  floor: { label: 'Übungen am Boden vermeiden', test: v => ['prone', 'side'].includes(v.position) || (v.position === 'lying' && v.bench == null && !(v.equipment || []).includes('bench') && !(v.equipment || []).includes('machine')) },
  kneeling: { label: 'Knien vermeiden', test: v => v.position === 'kneeling' }
};

export function variantAllowed(v, ctx) {
  if (!v || !v.equipment) return false;
  for (const e of v.equipment) if (!ctx.eq.has(e)) return false;
  if (ctx.exclude.has(v.id) || ctx.exclude.has(v.family)) return false;
  if ((v.skill || 1) > ctx.maxSkill) return false;
  if (ctx.avoid) for (const a of ctx.avoid) if (AVOID[a]?.test(v)) return false;
  return true;
}

function schemeFor(v, slot, profile) {
  const goal = profile.goal || 'general', lvl = profile.experience || 'beginner';
  const iso = !v.compound;
  const sets = DEFAULT_SETS;
  let reps, rest;
  if (v.log_type === 'time' || v.log_type === 'weight_time') {
    reps = lvl === 'beginner' ? [20, 30] : [30, 45]; rest = 60;
    return finish({ sets, reps, rest, unit: 'sec' });
  }
  if (v.log_type === 'weight_distance') return finish({ sets, reps: [20, 30], rest: 90, unit: 'm' });
  if (goal === 'strength') {
    if (slot.main) { reps = [3, 6]; rest = 180; }
    else if (!iso) { reps = [5, 8]; rest = 150; }
    else { reps = [8, 12]; rest = 90; }
  } else if (goal === 'hypertrophy') {
    if (slot.main) { reps = [6, 10]; rest = 120; }
    else if (!iso) { reps = [8, 12]; rest = 105; }
    else { reps = [10, 15]; rest = 75; }
  } else if (goal === 'fatloss') {
    // Abnehmen: Krafttraining erhält die Muskulatur im Kaloriendefizit; etwas kürzere Pausen, mittlere Wiederholungen
    if (slot.main) { reps = [8, 12]; rest = 90; }
    else if (!iso) { reps = [10, 12]; rest = 75; }
    else { reps = [12, 15]; rest = 60; }
  } else {
    if (slot.main) { reps = [6, 10]; rest = 120; }
    else if (!iso) { reps = [8, 12]; rest = 90; }
    else { reps = [10, 15]; rest = 60; }
  }
  if (v.log_type === 'reps' && reps[1] < 8) reps = [6, 12];
  return finish({ sets, reps, rest, unit: 'reps' });

  function finish(s) {
    const rir = lvl === 'beginner' ? [2, 3] : lvl === 'intermediate' ? [1, 3] : [0, 2];
    const out = [];
    const warm = slot.main && v.compound && v.load_basis !== 'bodyweight' && s.unit === 'reps' && (profile.minutes || 45) >= 30;
    if (warm) {
      out.push({ type: 'warmup', reps: [8, 10], rest: 60, unit: 'reps' });
      if (lvl !== 'beginner') out.push({ type: 'warmup', reps: [3, 5], rest: 90, unit: 'reps' });
    }
    for (let i = 0; i < s.sets; i++) out.push({ type: 'work', reps: s.reps, rest: s.rest, unit: s.unit, rir });
    return out;
  }
}

/**
 * Zeitannahmen in Sekunden – so, wie ein Training im Studio wirklich abläuft (keine Messung):
 * Gerät/Gewicht einrichten, je Satz in Position gehen und Gewicht aufnehmen, vorgegebene Pausen,
 * Wechsel zur nächsten Übung. Mobility: kurze Wege, kaum Einrichten.
 */
export const ZEITEN = {
  kraft: { setup: 60, prep: 25, prepWarm: 20, change: 90, implSwitch: 30, sideSwitch: 10 },
  mobility: { setup: 10, prep: 5, prepWarm: 5, change: 15, implSwitch: 0, sideSwitch: 5 },
  rampUp: 120 // Steigerungssätze vor der ersten schweren Grundübung, wenn der Plan keine Aufwärmsätze enthält
};

/** Allgemeines Aufwärmen (Minuten) passend zum Zeitbudget: 8–10 min bei normalen Einheiten, kürzer bei Kurz-Workouts. */
export function warmupMinutes(minutes) {
  return minutes >= 60 ? 10 : minutes >= 40 ? 8 : minutes >= 30 ? 6 : minutes > 15 ? 3 : 2;
}

const repRange = s => Array.isArray(s.reps) ? s.reps : [Number(s.reps) || 10, Number(s.reps) || 10];

/** Geschätzte Dauer einer Übung in Sekunden: Einrichten, Sätze, Pausen, Gerätewechsel, Wechsel zur nächsten Übung. */
export function estimateExercise(pe, v, prevImplement, art = 'kraft') {
  if (!v) return 0;
  const Z = ZEITEN[art] || ZEITEN.kraft;
  let t = Z.setup;
  if (prevImplement && prevImplement !== v.implement) t += Z.implSwitch;
  const rt = v.rep_time || 3.5;
  const uni = v.laterality === 'unilateral';
  pe.sets.forEach((s, i) => {
    const [lo, hi] = repRange(s);
    const mid = (lo + hi) / 2;
    const work = s.unit === 'sec' ? mid : s.unit === 'm' ? mid * 1.2 : mid * rt;
    t += work * (uni ? 2 : 1) + (uni ? Z.sideSwitch : 0) + (s.type === 'warmup' ? Z.prepWarm : Z.prep);
    t += i < pe.sets.length - 1 ? (s.rest ?? 90) : Z.change;
  });
  return t;
}

const schwer = v => v && v.compound && v.load_basis !== 'bodyweight';

export function estimateDay(day, byId) {
  if (day.type !== 'strength' && day.type !== 'mobility') return (day.endurance?.segments || []).reduce((a, s) => a + s.min * 60, 0);
  const art = day.type === 'mobility' ? 'mobility' : 'kraft';
  let t = day.warmup_min ? day.warmup_min * 60 : 0, prev = null;
  for (const pe of day.exercises) { const v = byId.get(pe.variant_id); t += estimateExercise(pe, v, prev, art); prev = v?.implement; }
  // Ohne Aufwärmsätze im Plan (z. B. eigener Plan) wärmt man sich vor der ersten schweren Grundübung trotzdem auf
  if (art === 'kraft' && !day.exercises.some(pe => pe.sets.some(s => s.type === 'warmup'))
    && day.exercises.some(pe => schwer(byId.get(pe.variant_id)))) t += ZEITEN.rampUp;
  return t;
}

export const IMPORT_WARMUP_MIN = 8;

/** Gespeicherte Schätzungen (est_min) neu berechnen – ältere Pläne wurden mit zu knappen Zeiten geschätzt.
 *  Tage mit unbekannten Übungen behalten ihren Wert. Eigene (importierte) Pläne bekommen 8 min Aufwärmen. */
export function refreshEstimates(p, byId) {
  if (!p?.days) return p;
  for (const d of p.days) {
    if (d.type !== 'strength' && d.type !== 'mobility') continue;
    if (!d.exercises?.length || d.exercises.some(pe => !byId.has(pe.variant_id))) continue;
    if (d.type === 'strength' && p.source === 'import' && !d.warmup_min) d.warmup_min = IMPORT_WARMUP_MIN;
    d.est_min = Math.round(estimateDay(d, byId) / 60);
  }
  return p;
}

/** Bekannte Grundübungen: werden bevorzugt, damit Pläne vertraut und gut erlernbar bleiben. */
const STAPLES = new Set('bench_bb_flat bench_db_flat chest_press_machine push_up push_up_incline push_up_knee lat_pulldown row_cable_close row_db_single row_machine_chest pull_up pull_up_assisted inverted_row_bar row_bb ohp_db_seated ohp_bb_standing lateral_raise_db face_pull reverse_fly_db curl_db curl_bb curl_hammer pushdown_rope oh_ext_cable squat_high_bar squat_goblet leg_press_45 lunge_reverse split_squat_db step_up_db leg_extension rdl_bb rdl_db deadlift hip_thrust_bb glute_bridge leg_curl_seated leg_curl_lying calf_raise_standing plank side_plank dead_bug crunch pallof_press back_extension farmer_carry kb_swing'.split(' '));

function pickForSlot(slot, catalog, ctx, dayUsed, weekUsed, seed) {
  const cands = [];
  for (const v of catalog) {
    if (!slot.p.includes(v.pattern)) continue;
    if (NON_STRENGTH_PATTERNS.has(v.pattern) || !STRENGTH_LOGS.has(v.log_type)) continue;
    if (!variantAllowed(v, ctx)) continue;
    if (slot.m && !(v.muscles?.primary || []).includes(slot.m)) continue;
    if (dayUsed.families.has(v.family) || dayUsed.ids.has(v.id)) continue;
    if (ON_REQUEST_FAMILIES.has(v.family) && !(ctx.prefer.has(v.id) || ctx.prefer.has(v.family))) continue;
    let s = 0;
    if (ctx.prefer.has(v.id) || ctx.prefer.has(v.family)) s += 6;
    if (slot.main) s += v.compound ? 3 : -4;
    if (slot.main && v.laterality !== 'bilateral') s -= 1;
    if ((v.muscles?.primary || []).some(m => ctx.focus.has(m))) s += 2;
    if (ctx.location === 'gym' && slot.main && ctx.goal === 'strength' && v.implement === 'barbell') s += 2;
    if (ctx.location !== 'gym' && v.implement === 'dumbbell') s += 1;
    const sk = v.skill || 1;
    if (ctx.level === 'beginner') s += sk === 1 ? 2 : 0; else if (sk === ctx.maxSkill) s += 0.5;
    if (ctx.level === 'beginner' && (v.implement === 'machine' || v.implement === 'cable') && ctx.location === 'gym') s += 1; // geführte Bewegung
    if (STAPLES.has(v.id)) s += ctx.level === 'beginner' ? 3 : 1.5; else if (slot.main) s -= 1.5;
    if (weekUsed.ids.has(v.id)) s -= (slot.main && STAPLES.has(v.id)) ? 3 : 8; else if (weekUsed.families.has(v.family)) s -= 2;
    s += (hash(v.id + seed) % 1000) / 4000; // reproduzierbarer Tie-Break
    cands.push({ v, s });
  }
  cands.sort((a, b) => b.s - a.s);
  return cands;
}

function reasonFor(v, slot, ctx) {
  const r = [];
  r.push(slot.main ? 'Hauptübung des Tages' : slot.opt ? 'Ergänzung (bei Zeitknappheit streichbar)' : 'Kernbestandteil');
  if (ctx.prefer.has(v.id) || ctx.prefer.has(v.family)) r.push('von dir bevorzugt');
  if ((v.muscles?.primary || []).some(m => ctx.focus.has(m))) r.push('trifft deinen Schwerpunkt');
  const eq = v.equipment.filter(e => e !== 'bodyweight').map(e => EQUIPMENT_NAMES[e] || e);
  r.push(eq.length ? `passt zu: ${eq.join(', ')}` : 'ohne Ausrüstung');
  return r.join(' · ');
}

function chooseSplit(n, level) {
  if (n <= 0) return [];
  if (n === 1) return ['full_a'];
  if (n === 2) return ['full_a', 'full_b'];
  if (n === 3) return level === 'beginner' ? ['full_a', 'full_b', 'full_c'] : ['push', 'pull', 'legs'];
  if (n === 4) return ['upper_a', 'lower_a', 'upper_b', 'lower_b'];
  if (n === 5) return ['upper_a', 'lower_a', 'push', 'pull', 'legs'];
  // 6–7 Tage: Push/Pull/Beine + Ober-/Unterkörper, dazu Ganzkörper (7 Tage = jeder Tag eine eigene Vorlage)
  return ['push', 'pull', 'legs', 'upper_b', 'lower_b', 'full_c', 'full_a'].slice(0, n);
}

const DEFAULT_DAYS = { 1: [2], 2: [0, 3], 3: [0, 2, 4], 4: [0, 1, 3, 4], 5: [0, 1, 2, 4, 5], 6: [0, 1, 2, 3, 4, 5], 7: [0, 1, 2, 3, 4, 5, 6] };

function allocateDayTypes(profile) {
  const days = Math.min(7, Math.max(1, profile.days || 3));
  const sports = new Set(profile.sports || ['strength']);
  const endSports = ['run', 'bike', 'swim'].filter(s => sports.has(s));
  const goal = profile.goal || 'general';
  let nEnd = 0;
  if (!sports.has('strength') && endSports.length) nEnd = days;
  else if (goal === 'endurance' && endSports.length) nEnd = days - (days <= 3 ? 1 : 2);
  else if (goal === 'hybrid' && endSports.length) nEnd = Math.floor(days / 2);
  else if (goal === 'fatloss' && endSports.length) nEnd = days >= 5 ? 2 : days >= 3 ? 1 : 0;
  else if (endSports.length && days >= 4) nEnd = 1;
  let nMob = sports.has('mobility') && days >= 4 ? 1 : 0;
  let nStr = days - nEnd - nMob;
  if (nStr < 0) { nStr = 0; }
  if (!sports.has('strength')) { nStr = 0; }
  if (nStr + nEnd + nMob < days) nEnd = days - nStr - nMob;
  if (!endSports.length) { nStr += nEnd; nEnd = 0; }
  return { days, nStr, nEnd, nMob, endSports };
}

function enduranceSession(sport, kind, minutes, level) {
  const m = Math.max(15, minutes);
  const wu = Math.max(5, Math.round(m * 0.15)), cd = 5;
  const main = Math.max(5, m - wu - cd);
  const SPORT = { run: 'Lauf', bike: 'Rad', swim: 'Schwimmen' }[sport];
  if (sport === 'run' && level === 'beginner') {
    const blocks = Math.max(3, Math.floor(main / 2.5));
    return { title: `${SPORT}: Gehen/Laufen`, kind: 'walk_run', segments: [
      { label: 'Zügig gehen', min: wu, target: 'RPE 2–3' },
      { label: `${blocks}× 1 min locker laufen / 1:30 min gehen`, min: Math.round(blocks * 2.5), target: 'RPE 4–5, Sprechen möglich' },
      { label: 'Auslaufen/Gehen', min: cd, target: 'RPE 2' }] };
  }
  if (kind === 'quality') {
    const reps = Math.max(3, Math.min(8, Math.floor(main / 5)));
    return { title: `${SPORT}: Intervalle`, kind, segments: [
      { label: 'Einlaufen locker', min: wu, target: 'RPE 3' },
      { label: `${reps}× 3 min zügig / 2 min locker`, min: reps * 5, target: 'RPE 7 in den Belastungen' },
      { label: 'Auslaufen', min: cd, target: 'RPE 2–3' }] };
  }
  if (kind === 'long') {
    return { title: `${SPORT}: Lange Einheit`, kind, segments: [
      { label: 'Locker beginnen', min: wu, target: 'RPE 3' },
      { label: 'Gleichmäßig im Grundlagenbereich', min: main, target: 'RPE 3–4, Gesprächstempo' },
      { label: 'Ausklingen', min: cd, target: 'RPE 2' }] };
  }
  if (sport === 'swim') {
    return { title: `${SPORT}: Technik & Grundlage`, kind: 'easy', segments: [
      { label: 'Einschwimmen gemischt', min: wu, target: 'locker' },
      { label: 'Technikblöcke (z. B. Beinschlag, Zugübungen) + ruhige Bahnen', min: main, target: 'RPE 3–5' },
      { label: 'Ausschwimmen', min: cd, target: 'locker' }] };
  }
  return { title: `${SPORT}: Locker`, kind: 'easy', segments: [
    { label: 'Locker beginnen', min: wu, target: 'RPE 2–3' },
    { label: 'Ruhig im Grundlagenbereich', min: main, target: 'RPE 3–4' },
    { label: 'Ausklingen', min: cd, target: 'RPE 2' }] };
}

/**
 * Wochenplan erzeugen.
 * @param {object} profile goal, experience, days, minutes, location, equipment[], exclude[], prefer[], focus[], sports[], weekdays[]
 * @param {Array} catalog Übungsvarianten
 */
export function generatePlan(profile, catalog, { seed = 'athvx', now = new Date().toISOString() } = {}) {
  const byId = new Map(catalog.map(v => [v.id, v]));
  const level = profile.experience || 'beginner';
  const minutes = Math.max(15, Math.min(180, profile.minutes || 45));
  const ctx = {
    eq: availableEquipment(profile), exclude: new Set(profile.exclude || []), prefer: new Set(profile.prefer || []),
    focus: new Set(profile.focus || []), maxSkill: LEVEL_SKILL[level] || 1, level, goal: profile.goal || 'general',
    location: profile.location || 'gym', avoid: profile.avoid || []
  };
  const alloc = allocateDayTypes(profile);
  const split = chooseSplit(alloc.nStr, level);
  const weekUsed = { ids: new Set(), families: new Set() };
  const tradeoffs = [], assumptions = [], warnings = [];

  // Reihenfolge der Tagesarten: Kraft und Ausdauer abwechseln (Interferenz reduzieren)
  const types = [];
  let si = 0, ei = 0;
  const endKinds = level === 'beginner' ? ['easy', 'easy', 'long'] : ['easy', 'quality', 'long', 'easy', 'quality'];
  const total = alloc.nStr + alloc.nEnd + alloc.nMob;
  let s = alloc.nStr, e = alloc.nEnd, mo = alloc.nMob;
  for (let i = 0; i < total; i++) {
    const wantEnd = e > 0 && (s === 0 || (i % 2 === 1 && e > 0) || e > s);
    if (wantEnd) { types.push({ type: 'endurance', idx: ei++ }); e--; }
    else if (s > 0) { types.push({ type: 'strength', idx: si++ }); s--; }
    else if (mo > 0) { types.push({ type: 'mobility' }); mo--; }
  }
  if (mo > 0) for (; mo > 0; mo--) types.push({ type: 'mobility' });

  let weekdays = (profile.weekdays || []).slice().sort((a, b) => a - b);
  if (weekdays.length !== alloc.days) {
    if (weekdays.length) assumptions.push('Bevorzugte Tage passten nicht zur Anzahl – Standardverteilung genutzt.');
    weekdays = DEFAULT_DAYS[alloc.days];
  }

  const days = types.map((t, i) => {
    const wd = weekdays[i];
    if (t.type === 'endurance') {
      const sport = alloc.endSports[t.idx % alloc.endSports.length];
      const isLast = t.idx === alloc.nEnd - 1 && alloc.nEnd >= 2;
      const kind = isLast ? 'long' : endKinds[t.idx % endKinds.length];
      const ses = enduranceSession(sport, kind, minutes, level);
      return { id: `d${i}`, weekday: wd, type: sport, title: ses.title, budget_min: minutes, endurance: ses, exercises: [], notes: [] };
    }
    if (t.type === 'mobility') {
      const mob = catalog.filter(v => v.pattern === 'mobility' && variantAllowed(v, ctx))
        .sort((a, b) => hash(a.id + seed) - hash(b.id + seed));
      const n = Math.max(3, Math.min(8, Math.floor(minutes / 4)));
      const ex = mob.slice(0, n).map(v => ({
        variant_id: v.id, priority: 'core', reason: 'Beweglichkeit · sanft, ohne Schmerz',
        sets: [{ type: 'work', reps: [30, 45], rest: 15, unit: 'sec' }, { type: 'work', reps: [30, 45], rest: 15, unit: 'sec' }],
        alternatives: mob.filter(x => x.id !== v.id).slice(0, 3).map(x => x.id)
      }));
      return { id: `d${i}`, weekday: wd, type: 'mobility', title: 'Mobility', budget_min: minutes, warmup_min: 0, exercises: ex, notes: [] };
    }
    const tpl = TEMPLATES[split[t.idx]];
    const day = { id: `d${i}`, weekday: wd, type: 'strength', template: split[t.idx], title: tpl.title, budget_min: minutes, warmup_min: warmupMinutes(minutes), exercises: [], notes: [] };
    const dayUsed = { ids: new Set(), families: new Set() };
    let slots = tpl.slots.slice();
    // Schwerpunkt: zusätzliche optionale Slots für gewählte Muskeln, falls der Tag sie nicht bereits trifft
    for (const f of ctx.focus) if (FOCUS_SLOT[f]) slots.push({ ...FOCUS_SLOT[f], opt: 1, focus: f });
    for (const slot of slots) {
      const c = pickForSlot(slot, catalog, ctx, dayUsed, weekUsed, seed + day.id);
      if (!c.length) {
        if (!slot.opt) day.notes.push(`Kein passendes Gerät für Muster „${slot.p.join('/')}“ – Slot ausgelassen.`);
        continue;
      }
      if (slot.focus && day.exercises.some(pe => (byId.get(pe.variant_id).muscles.primary || []).includes(slot.focus))) continue;
      const v = c[0].v;
      dayUsed.ids.add(v.id); dayUsed.families.add(v.family);
      day.exercises.push({
        variant_id: v.id, priority: slot.main ? 'main' : slot.opt ? 'optional' : 'core', focus: slot.focus || null,
        reason: reasonFor(v, slot, ctx), sets: schemeFor(v, slot, profile),
        alternatives: c.slice(1).filter(x => x.v.family !== v.family).slice(0, 3).map(x => x.v.id)
      });
    }
    for (const pe of day.exercises) { weekUsed.ids.add(pe.variant_id); weekUsed.families.add(byId.get(pe.variant_id).family); }
    fitToBudget(day, byId, tradeoffs);
    return day;
  });

  for (const d of days) d.est_min = Math.round(estimateDay(d, byId) / 60);
  for (const d of days) if (d.type === 'strength' && d.exercises.length < 2) {
    warnings.push(`${WEEKDAYS_LONG[d.weekday]}: Nur ${d.exercises.length} Übung(en) möglich – Teilplan. Mehr Ausrüstung oder Zeit ergänzen.`);
  }

  if (!profile.equipment?.length) assumptions.push(`Ausrüstung aus Standortprofil „${({ gym: 'Studio', home: 'Zuhause', travel: 'Unterwegs' })[ctx.location]}“ angenommen.`);
  assumptions.push('Dauer geschätzt aus Setup, Satz- und Pausenzeiten, Gerätewechsel und Aufwärmpuffer – keine Messung.');
  if (alloc.nEnd && alloc.nStr) assumptions.push('Kraft- und Ausdauertage abwechselnd verteilt, um Beinbelastung vor intensiven Läufen zu vermeiden.');

  const inputs_used = [
    `Ziel: ${GOALS[ctx.goal]}`, `Erfahrung: ${LEVELS[level]}`, `${alloc.days} Tage à ${minutes} min`,
    `Ort: ${({ gym: 'Studio', home: 'Zuhause', travel: 'Unterwegs' })[ctx.location]}`,
    ctx.focus.size ? `Schwerpunkte: ${[...ctx.focus].length}` : null,
    ctx.exclude.size ? `${ctx.exclude.size} ausgeschlossene Übung(en)` : null,
    ctx.prefer.size ? `${ctx.prefer.size} bevorzugte Übung(en)` : null,
    ctx.avoid.length ? `Einschränkungen: ${ctx.avoid.map(a => AVOID[a]?.label).filter(Boolean).join(', ')}` : null
  ].filter(Boolean);

  return {
    engine_version: ENGINE_VERSION, created_at: now, source: 'generator',
    inputs: deepCopy(profile), days,
    rationale: {
      summary: summaryText(alloc, split, minutes, level),
      inputs_used, assumptions, tradeoffs, warnings
    },
    progression: { rule: 'double_progression', note: 'Gewicht erst steigern, wenn alle Arbeitssätze das obere Ende des Wiederholungsbereichs erreichen.' }
  };
}

function summaryText(alloc, split, minutes, level) {
  const parts = [];
  if (alloc.nStr) parts.push(`${alloc.nStr}× Kraft (${split.map(k => TEMPLATES[k].title).join(', ')})`);
  if (alloc.nEnd) parts.push(`${alloc.nEnd}× Ausdauer`);
  if (alloc.nMob) parts.push('1× Mobility');
  return `${parts.join(' + ')} pro Woche, jeweils höchstens ${minutes} Minuten. Komplexität passend für ${LEVELS[level]}.`;
}

/** Tag ans Zeitbudget anpassen; Kernplan bleibt stimmig, Kürzungen werden begründet. */
export function fitToBudget(day, byId, tradeoffs = []) {
  const budget = day.budget_min * 60;
  const est = () => estimateDay(day, byId);
  const name = pe => byId.get(pe.variant_id)?.name || pe.variant_id;
  // 1. optionale Übungen von hinten streichen (Schwerpunkt-Slots zuletzt)
  while (est() > budget) {
    const opts = day.exercises.map((pe, i) => ({ pe, i })).filter(x => x.pe.priority === 'optional');
    if (!opts.length) break;
    const victim = opts.filter(x => !x.pe.focus).pop() || opts.pop();
    day.exercises.splice(victim.i, 1);
    tradeoffs.push(`${name(victim.pe)} (${day.title}) verschoben – Zeitbudget ${day.budget_min} min.`);
  }
  // 2. Aufwärmsätze reduzieren
  for (const pe of day.exercises) {
    if (est() <= budget) break;
    const w = pe.sets.filter(s => s.type === 'warmup');
    if (w.length > 1) { pe.sets.splice(pe.sets.indexOf(w[1]), 1); tradeoffs.push(`${name(pe)}: ein Aufwärmsatz weniger.`); }
  }
  // 3. Kernübungen von hinten streichen, mindestens 2 behalten
  while (est() > budget && day.exercises.length > 2) {
    const pe = day.exercises.pop();
    tradeoffs.push(`${name(pe)} (${day.title}) gestrichen – passt nicht ins Zeitbudget.`);
  }
  if (est() > budget) day.notes.push(`Geschätzt ${Math.round(est() / 60)} min – über dem Budget von ${day.budget_min} min. Teilplan: Pausen individuell kürzen oder Zeit erhöhen.`);
  return day;
}

/** Plan-Patch: heutigen Tag auf X Minuten kürzen (für Coach/Kalender). Gibt neuen Tag + Begründung zurück. */
export function shortenDay(day, minutes, catalog) {
  const byId = new Map(catalog.map(v => [v.id, v]));
  const d = deepCopy(day); d.budget_min = minutes;
  if (d.type !== 'strength' && d.type !== 'mobility') {
    const factor = Math.min(1, minutes / Math.max(1, d.budget_min));
    const segs = d.endurance.segments; const tot = segs.reduce((a, s) => a + s.min, 0);
    const scale = Math.min(1, minutes / tot);
    segs.forEach(s => { s.min = Math.max(3, Math.round(s.min * scale)); });
    d.est_min = segs.reduce((a, s) => a + s.min, 0);
    return { day: d, tradeoffs: [`Alle Abschnitte proportional auf ca. ${d.est_min} min gekürzt.`], factor };
  }
  d.warmup_min = Math.min(d.warmup_min ?? warmupMinutes(minutes), warmupMinutes(minutes));
  const tradeoffs = [];
  fitToBudget(d, byId, tradeoffs);
  d.est_min = Math.round(estimateDay(d, byId) / 60);
  return { day: d, tradeoffs };
}

/** Ersatz-Engine (Kap. 17): Muster, Zielmuskeln, Equipment, Erfahrung, Ausschlüsse. */
export function substitutes(variant, catalog, profile = {}, { limit = 5, onlyAvailable = true } = {}) {
  if (!variant) return [];
  const ctx = {
    eq: availableEquipment(profile), exclude: new Set(profile.exclude || []), prefer: new Set(profile.prefer || []),
    maxSkill: LEVEL_SKILL[profile.experience || 'advanced'] || 3, avoid: profile.avoid || []
  };
  const prim = new Set(variant.muscles?.primary || []);
  const out = [];
  for (const v of catalog) {
    if (v.id === variant.id) continue;
    if (onlyAvailable && !variantAllowed(v, ctx)) continue;
    const sharedPrim = (v.muscles?.primary || []).filter(m => prim.has(m)).length;
    if (!sharedPrim) continue;
    let s = sharedPrim * 3;
    if (v.pattern === variant.pattern) s += 4;
    if ((variant.subs || []).includes(v.id)) s += 3;
    if (v.family === variant.family) s += 1;
    if (v.compound === variant.compound) s += 1;
    if (v.implement === variant.implement) s -= 1; // anderes Gerät ist meist der Sinn
    if (ctx.prefer.has(v.id)) s += 2;
    const why = [];
    if (v.pattern === variant.pattern) why.push('gleiches Bewegungsmuster');
    why.push(`${sharedPrim === prim.size ? 'gleiche' : 'überlappende'} Zielmuskeln`);
    const eq = v.equipment.filter(e => e !== 'bodyweight').map(e => EQUIPMENT_NAMES[e] || e);
    why.push(eq.length ? eq.join(', ') : 'ohne Geräte');
    if (v.compound !== variant.compound) why.push(v.compound ? 'mehrgelenkig' : 'Isolationsübung – weniger Gesamtlast');
    out.push({ id: v.id, score: s + (hash(v.id) % 100) / 1000, why: why.join(' · '), compromise: v.laterality !== variant.laterality ? 'einseitig – dauert länger' : null });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, limit);
}

/** Lauf-/Wettkampfplan (Kap. 21): konservativ, max. ~10 % Steigerung, Entlastungswoche, Taper. */
export function makeRacePlan({ distance = '10k', weeks = 10, daysPerWeek = 3, minutes = 45, level = 'beginner', recent5kSec = null }) {
  const D = { '5k': { name: '5 km', longCap: 60 }, '10k': { name: '10 km', longCap: 80 }, hm: { name: 'Halbmarathon', longCap: 120 }, m: { name: 'Marathon', longCap: 180 } }[distance] || { name: distance, longCap: 90 };
  weeks = Math.max(4, Math.min(24, weeks | 0));
  daysPerWeek = Math.max(2, Math.min(6, daysPerWeek | 0));
  const startLong = Math.min(D.longCap * 0.5, Math.max(25, minutes));
  let paces = null;
  if (recent5kSec && recent5kSec > 600) {
    const p5 = recent5kSec / 5; // s/km
    paces = { easy: [p5 + 60, p5 + 90], tempo: [p5 + 15, p5 + 30], interval: [p5 - 5, p5 + 10], note: 'Schätzung aus deiner 5-km-Zeit – keine gemessene Schwelle.' };
  }
  const plan = [];
  let long = startLong, easy = Math.min(minutes, 35);
  for (let w = 1; w <= weeks; w++) {
    const recovery = w % 4 === 0 && w < weeks - 1;
    const taper = w >= weeks - 1;
    const f = recovery ? 0.8 : taper ? (w === weeks ? 0.5 : 0.7) : 1;
    const sessions = [];
    sessions.push({ kind: 'long', label: 'Lange Einheit', min: Math.round(Math.min(D.longCap, long) * f), target: 'RPE 3–4' });
    for (let i = 1; i < daysPerWeek; i++) {
      if (i === 1 && level !== 'beginner' && !recovery) sessions.push({ kind: 'quality', label: w % 2 ? 'Intervalle 5–6× 3 min' : 'Tempodauerlauf 15–25 min', min: Math.round(Math.min(minutes, 50) * f), target: 'RPE 7' });
      else sessions.push({ kind: 'easy', label: level === 'beginner' && w <= 3 ? 'Gehen/Laufen im Wechsel' : 'Lockerer Lauf', min: Math.round(Math.min(minutes, easy) * f), target: 'RPE 3–4' });
    }
    if (w === weeks) sessions[0] = { kind: 'race', label: `Wettkampf ${D.name}`, min: null, target: 'Dein Renntag – Tempo nach Gefühl' };
    plan.push({ week: w, focus: taper ? 'Taper' : recovery ? 'Entlastung' : w <= weeks / 3 ? 'Grundlage' : 'Aufbau', sessions });
    if (!recovery && !taper) { long = long * 1.1; easy = Math.min(minutes, easy * 1.05); }
  }
  return { distance: D.name, weeks, daysPerWeek, paces, plan, rules: ['Langer Lauf steigt höchstens ~10 % pro Woche.', 'Jede 4. Woche Entlastung.', 'Letzte zwei Wochen Taper.', 'Verpasste Einheiten werden nicht nachgeholt, sondern der Plan läuft normal weiter.'], engine_version: ENGINE_VERSION };
}
