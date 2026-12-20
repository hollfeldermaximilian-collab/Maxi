// Statistik, PRs, Progression, Muskelanalyse, Scheibenrechner (Kap. 16, 17, 18, 19).
// Alles deterministisch: identische Eingaben → identische Ergebnisse.

import { round } from './util.js';

export const STATS_VERSION = 'stats-1.1';
export const VOLUME_DEFINITION = 'Arbeitsvolumen = Σ (Last × Wiederholungen) aller abgeschlossenen Nicht-Aufwärmsätze. Last wie protokolliert (bei Kurzhanteln pro Hantel, bei Zusatzlast nur die Zusatzlast). Unterstützte Sätze zählen nicht.';
export const E1RM_METHOD = 'Geschätztes 1RM nach Epley: Last × (1 + Wdh./30), nur für 1–12 Wdh. bei Mehrgelenksübungen mit Gewicht. Unsicherheit ca. ±5–10 %.';

const LOADED = new Set(['total', 'per_dumbbell', 'per_side', 'machine_stack', 'cable_stack', 'bodyweight_plus', 'band']);
export const SET_TYPES = { warmup: 'Aufwärmen', work: 'Arbeitssatz', top: 'Topsatz', backoff: 'Backoff', drop: 'Dropsatz', amrap: 'AMRAP', failed: 'Fehlversuch' };

export function isWork(s) { return !!s && s.done && s.type !== 'warmup'; }
export function isComparableWork(s) { return isWork(s) && s.type !== 'failed' && s.type !== 'drop'; }

export function setVolume(s, v) {
  if (!isWork(s) || !(s.weight_kg > 0) || !(s.reps > 0)) return 0;
  if (v && !LOADED.has(v.load_basis)) return 0;
  return s.weight_kg * s.reps;
}

export function e1rm(weight, reps) {
  if (!(weight > 0) || !(reps >= 1) || reps > 12) return null;
  return reps === 1 ? weight : weight * (1 + reps / 30);
}

export function e1rmEligible(v) { return !!v && v.compound && LOADED.has(v.load_basis) && v.log_type === 'weight_reps'; }

export function sessionDurationSec(s) {
  if (!s.started_at) return 0;
  const end = s.ended_at ? new Date(s.ended_at) : new Date();
  const paused = s.paused_ms || 0;
  return Math.max(0, Math.round((end - new Date(s.started_at) - paused) / 1000));
}

export function sessionSummary(session, byId) {
  let volume = 0, workSets = 0, reps = 0, timeSec = 0;
  const muscles = {};
  for (const ex of session.exercises || []) {
    const v = byId.get(ex.variant_id);
    for (const s of ex.sets || []) {
      if (!isWork(s)) continue;
      workSets++; reps += s.reps || 0; timeSec += s.sec || 0;
      volume += setVolume(s, v);
      for (const m of v?.muscles?.primary || []) (muscles[m] ||= { direct: 0, indirect: 0 }).direct++;
      for (const m of v?.muscles?.secondary || []) (muscles[m] ||= { direct: 0, indirect: 0 }).indirect++;
    }
  }
  return { duration_sec: sessionDurationSec(session), volume_kg: round(volume, 1), work_sets: workSets, reps, time_sec: timeSec, muscles, exercises: (session.exercises || []).filter(e => e.sets?.some(isWork)).length };
}

/** Letzte Leistung einer Variante (gleiche Variante, gleiche Seite) vor einem Zeitpunkt. */
export function lastPerformance(variantId, sessions, { before = null, excludeId = null } = {}) {
  const list = sessions.filter(s => s.status === 'done' && s.id !== excludeId && (!before || s.started_at < before))
    .sort((a, b) => (b.started_at || '').localeCompare(a.started_at || ''));
  for (const s of list) {
    const ex = (s.exercises || []).find(e => e.variant_id === variantId && e.sets?.some(isWork));
    if (ex) return { session_id: s.id, date: s.date, started_at: s.started_at, sets: ex.sets.filter(x => x.done) };
  }
  return null;
}

/** Persönliche Bestleistungen je Variante. */
export function computePRs(sessions, byId) {
  const prs = {};
  const done = sessions.filter(s => s.status === 'done').sort((a, b) => (a.started_at || '').localeCompare(b.started_at || ''));
  for (const s of done) {
    for (const ex of s.exercises || []) {
      const v = byId.get(ex.variant_id); if (!v) continue;
      const p = prs[v.id] ||= { variant_id: v.id, maxWeight: null, bestE1rm: null, bestVolume: null, maxReps: null, repsAt: {} };
      let vol = 0;
      for (const set of ex.sets || []) {
        if (!isComparableWork(set)) continue;
        vol += setVolume(set, v);
        if (set.weight_kg > 0 && LOADED.has(v.load_basis)) {
          if (!p.maxWeight || set.weight_kg > p.maxWeight.value) p.maxWeight = { value: set.weight_kg, reps: set.reps, date: s.date, session_id: s.id };
          const k = String(round(set.weight_kg, 2));
          if (!p.repsAt[k] || set.reps > p.repsAt[k].value) p.repsAt[k] = { value: set.reps, date: s.date, session_id: s.id };
          if (e1rmEligible(v)) {
            const e = e1rm(set.weight_kg, set.reps);
            if (e && (!p.bestE1rm || e > p.bestE1rm.value)) p.bestE1rm = { value: round(e, 1), date: s.date, session_id: s.id, from: { w: set.weight_kg, r: set.reps } };
          }
        } else if (set.reps > 0 && !LOADED.has(v.load_basis)) {
          if (!p.maxReps || set.reps > p.maxReps.value) p.maxReps = { value: set.reps, date: s.date, session_id: s.id };
        }
        if (set.sec > 0 && v.log_type === 'time') {
          if (!p.maxTime || set.sec > p.maxTime.value) p.maxTime = { value: set.sec, date: s.date, session_id: s.id };
        }
      }
      if (vol > 0 && (!p.bestVolume || vol > p.bestVolume.value)) p.bestVolume = { value: round(vol, 1), date: s.date, session_id: s.id };
    }
  }
  return prs;
}

/** Neue Bestleistungen einer Session im Vergleich zu allen vorherigen. */
export function newPRs(session, history, byId) {
  const before = computePRs(history.filter(h => h.id !== session.id && h.status === 'done' && (h.started_at || '') < (session.started_at || '')), byId);
  const after = computePRs([...history.filter(h => h.id !== session.id && (h.started_at || '') < (session.started_at || '')), { ...session, status: 'done' }], byId);
  const out = [];
  for (const [id, a] of Object.entries(after)) {
    const b = before[id];
    if (!b) continue; // erste Einheit einer Übung ist Ausgangswert, kein PR
    if (a.maxWeight && a.maxWeight.session_id === session.id && (!b.maxWeight || a.maxWeight.value > b.maxWeight.value)) out.push({ variant_id: id, kind: 'weight', value: a.maxWeight.value, prev: b.maxWeight?.value ?? null });
    if (a.bestE1rm && a.bestE1rm.session_id === session.id && (!b.bestE1rm || a.bestE1rm.value > b.bestE1rm.value)) out.push({ variant_id: id, kind: 'e1rm', value: a.bestE1rm.value, prev: b.bestE1rm?.value ?? null });
    if (a.bestVolume && a.bestVolume.session_id === session.id && (!b.bestVolume || a.bestVolume.value > b.bestVolume.value)) out.push({ variant_id: id, kind: 'volume', value: a.bestVolume.value, prev: b.bestVolume?.value ?? null });
    if (a.maxReps && a.maxReps.session_id === session.id && (!b.maxReps || a.maxReps.value > b.maxReps.value)) out.push({ variant_id: id, kind: 'reps', value: a.maxReps.value, prev: b.maxReps?.value ?? null });
  }
  return out;
}

/** Muskelreiz-Schätzung: direkte/indirekte Arbeitssätze, normiert auf ~10 direkte Sätze pro Woche. */
export function muscleLoad(sessions, byId, days = 7) {
  const res = {};
  for (const s of sessions) {
    if (s.status !== 'done') continue;
    const sum = sessionSummary(s, byId);
    for (const [m, c] of Object.entries(sum.muscles)) {
      const r = res[m] ||= { direct: 0, indirect: 0 };
      r.direct += c.direct; r.indirect += c.indirect;
    }
  }
  const target = 10 * days / 7;
  for (const r of Object.values(res)) r.score = Math.min(1, (r.direct + 0.5 * r.indirect) / target);
  return res;
}

export const PROGRESSION_VERSION = 'prog-1.0';

function increment(v) {
  if (!v) return 2.5;
  if (v.load_basis === 'per_dumbbell') return 2;
  if (v.load_basis === 'machine_stack' || v.load_basis === 'cable_stack') return 2.5;
  if (v.compound && (v.pattern === 'squat' || v.pattern === 'hinge')) return 5;
  return 2.5;
}

/**
 * Double Progression: Steigerung nur, wenn in der letzten vergleichbaren Einheit alle Arbeitssätze
 * mit gleicher Last das obere Ende erreichten (und RIR, falls protokolliert, ≥ 1).
 */
export function suggestProgression(v, repRange, sessions, { excludeId = null } = {}) {
  const base = { rule_version: PROGRESSION_VERSION, variant_id: v?.id };
  if (!v || !repRange || v.log_type !== 'weight_reps') return { ...base, action: 'none', reason: 'Keine lastbasierte Übung.' };
  const done = sessions.filter(s => s.status === 'done' && s.id !== excludeId)
    .sort((a, b) => (b.started_at || '').localeCompare(a.started_at || ''));
  const logs = [];
  for (const s of done) {
    const ex = (s.exercises || []).find(e => e.variant_id === v.id);
    const work = ex?.sets?.filter(isComparableWork).filter(x => x.weight_kg > 0 && x.reps > 0) || [];
    if (work.length) logs.push({ date: s.date, work });
    if (logs.length >= 2) break;
  }
  if (!logs.length) return { ...base, action: 'none', reason: 'Noch keine vergleichbaren Arbeitssätze – Startgewicht frei wählen.' };
  const [lo, hi] = repRange;
  const last = logs[0];
  const w = Math.max(...last.work.map(s => s.weight_kg));
  const atW = last.work.filter(s => s.weight_kg === w);
  const allTop = atW.length >= 2 && atW.every(s => s.reps >= hi);
  const rirOk = atW.every(s => s.rir == null || s.rir >= 1);
  const missed = atW.filter(s => s.reps < lo).length >= Math.ceil(atW.length / 2);
  const basis = `Letzte Einheit (${last.date}): ${atW.map(s => `${s.weight_kg}×${s.reps}`).join(', ')}`;
  if (allTop && rirOk) {
    const nw = round(w + increment(v), 2);
    return { ...base, action: 'increase', weight_kg: nw, from_kg: w, reason: `Alle Sätze mit ${w} kg erreichten ${hi}+ Wdh. → +${increment(v)} kg, Ziel wieder ${lo} Wdh. aufwärts.`, basis };
  }
  if (missed && logs[1]) {
    const prevW = Math.max(...logs[1].work.map(s => s.weight_kg));
    const prevMissed = logs[1].work.filter(s => s.weight_kg === prevW && s.reps < lo).length >= Math.ceil(logs[1].work.length / 2);
    if (prevMissed && prevW === w) {
      const nw = round(w * 0.9 / 0.5, 0) * 0.5;
      return { ...base, action: 'reduce', weight_kg: nw, from_kg: w, reason: `Zweimal in Folge unter ${lo} Wdh. mit ${w} kg → etwa 10 % leichter und sauber aufbauen (Vorschlag, kein Muss).`, basis };
    }
  }
  return { ...base, action: 'hold', weight_kg: w, from_kg: w, reason: `Gewicht halten (${w} kg) und Wiederholungen Richtung ${hi} steigern.`, basis };
}

/**
 * Scheibenrechner: Stange + Scheiben je Seite mit verfügbarer Anzahl pro Seite.
 * Gibt exakte Beladung oder "nicht möglich" mit nächsten erreichbaren Optionen.
 */
export function plateCalc(targetKg, barKg, plates) {
  const perSide = (targetKg - barKg) / 2;
  if (perSide < 0) return { ok: false, reason: 'Ziel liegt unter dem Stangengewicht.', lower: null, higher: barKg };
  // erreichbare Summen je Seite (gebunden durch Anzahl) – kleines Rucksackproblem, Schritt 0,05 kg
  const items = [];
  for (const p of plates) for (let i = 0; i < (p.n || 0); i++) items.push(p.w);
  items.sort((a, b) => b - a);
  const scale = 20; // 0.05 kg
  const reach = new Map([[0, []]]);
  for (const w of items) {
    const add = [];
    for (const [sum, combo] of reach) {
      const ns = sum + Math.round(w * scale);
      if (!reach.has(ns)) add.push([ns, [...combo, w]]);
    }
    for (const [k, c] of add) if (!reach.has(k)) reach.set(k, c);
  }
  const t = Math.round(perSide * scale);
  if (reach.has(t)) return { ok: true, perSide: reach.get(t).sort((a, b) => b - a), total: targetKg };
  let lo = null, hi = null;
  for (const k of reach.keys()) {
    if (k < t && (lo == null || k > lo)) lo = k;
    if (k > t && (hi == null || k < hi)) hi = k;
  }
  return {
    ok: false, reason: 'Mit deinem Scheibenbestand nicht exakt möglich.',
    lower: lo == null ? null : { total: round(barKg + 2 * lo / scale, 2), perSide: reach.get(lo).sort((a, b) => b - a) },
    higher: hi == null ? null : { total: round(barKg + 2 * hi / scale, 2), perSide: reach.get(hi).sort((a, b) => b - a) }
  };
}

/** Replay-Timeline aus Session-Events rekonstruieren (Kap. 19). Nur vorhandene Daten. */
export function replayTimeline(session, byId) {
  const start = new Date(session.started_at).getTime();
  const items = [];
  for (const ex of session.exercises || []) {
    for (const s of ex.sets || []) {
      if (!s.done || !s.done_at) continue;
      items.push({ t: (new Date(s.done_at).getTime() - start) / 1000, kind: 'set', variant_id: ex.variant_id, name: byId.get(ex.variant_id)?.name || ex.variant_id, set: s });
    }
  }
  for (const e of session.events || []) {
    if (['pause', 'resume', 'ex_swap', 'ex_add'].includes(e.type)) items.push({ t: (new Date(e.t).getTime() - start) / 1000, kind: e.type, data: e.data });
  }
  items.sort((a, b) => a.t - b.t);
  return { duration: sessionDurationSec(session), items };
}
