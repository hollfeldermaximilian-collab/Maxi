// Gamification (Kap. 37): idempotentes XP-Ledger, Tageslimit gegen Farming,
// keine XP für Last, Volumen, Unteressen oder Gewichtsverlust. Streak mit Ruhetagen und Freeze.

import { addDays, weekdayMon0, localDate } from './util.js';

export const XP_RULES = {
  workout_completed: { xp: 50, label: 'Training abgeschlossen' },
  activity_logged: { xp: 30, label: 'Ausdauereinheit' },
  mobility_done: { xp: 20, label: 'Mobility' },
  comeback: { xp: 30, label: 'Wiedereinstieg nach Pause' },
  learning: { xp: 10, label: 'Technik gelernt' },
  challenge_joined: { xp: 15, label: 'Challenge beigetreten' },
  checkin: { xp: 5, label: 'Check-in' },
  friend_added: { xp: 10, label: 'Freund hinzugefügt' }
};
export const DAILY_CAP = 150;

/** Neues Ledger-Ereignis anwenden. Gibt { ledger, awarded } zurück; doppelte IDs vergeben nichts. */
export function award(ledger, { id, type, at = new Date().toISOString(), day = localDate(new Date(at)) }) {
  if (!XP_RULES[type]) return { ledger, awarded: 0, reason: 'unknown' };
  if (ledger.some(e => e.id === id)) return { ledger, awarded: 0, reason: 'duplicate' };
  const today = ledger.filter(e => e.day === day).reduce((a, e) => a + e.xp, 0);
  const xp = Math.max(0, Math.min(XP_RULES[type].xp, DAILY_CAP - today));
  const entry = { id, type, xp, at, day };
  return { ledger: [...ledger, entry], awarded: xp, entry, reason: xp ? 'ok' : 'daily_cap' };
}

export function totalXP(ledger) { return ledger.reduce((a, e) => a + e.xp, 0); }

/** Level L benötigt kumuliert 100·(L−1)·L/2 XP: 0, 100, 300, 600, 1000 … */
export function levelFor(xp) {
  let L = 1; while (100 * L * (L + 1) / 2 <= xp) L++;
  const cur = 100 * (L - 1) * L / 2, next = 100 * L * (L + 1) / 2;
  return { level: L, into: xp - cur, need: next - cur, progress: (xp - cur) / (next - cur) };
}

/**
 * Streak in Tagen. Ein Tag zählt, wenn: Aktivität/Training geloggt, ODER kein Trainingstag laut Plan (Ruhetag),
 * ODER ein kostenloser Freeze greift (2 pro Kalendermonat, automatisch), ODER Pause-Modus aktiv war.
 * Heute zählt nur, wenn schon aktiv – sonst bleibt die Serie bis gestern bestehen (keine Schuldtexte).
 */
export function streak({ activeDays, plannedWeekdays = [], pauses = [], today = localDate(), freezesPerMonth = 2, maxLookback = 400 }) {
  const active = new Set(activeDays);
  const planned = new Set(plannedWeekdays);
  const inPause = d => pauses.some(p => d >= p.from && d <= (p.to || '9999-12-31'));
  if (!active.size) return { days: 0, freezesUsed: 0 };
  let d = active.has(today) ? today : addDays(today, -1);
  let n = 0, frozen = 0, anyActive = false;
  const used = {};
  for (let i = 0; i < maxLookback; i++) {
    const wd = weekdayMon0(d);
    const month = d.slice(0, 7);
    if (active.has(d)) { n++; anyActive = true; }
    else if (inPause(d)) { /* pausiert: zählt nicht, bricht nicht */ }
    else if (planned.size && !planned.has(wd)) { n++; } // geplanter Ruhetag
    else if ((used[month] || 0) < freezesPerMonth) { used[month] = (used[month] || 0) + 1; frozen++; n++; }
    else break;
    d = addDays(d, -1);
    if (d < [...active].sort()[0]) break;
  }
  return { days: anyActive ? n : 0, freezesUsed: frozen };
}

export const BADGES = [
  { id: 'first_workout', name: 'Erste Einheit', desc: 'Dein erstes abgeschlossenes Training.', test: s => s.workouts >= 1 },
  { id: 'ten_workouts', name: 'Zehn Einheiten', desc: '10 abgeschlossene Trainings.', test: s => s.workouts >= 10 },
  { id: 'fifty_workouts', name: 'Fünfzig Einheiten', desc: '50 abgeschlossene Trainings.', test: s => s.workouts >= 50 },
  { id: 'first_activity', name: 'Unterwegs', desc: 'Erste Ausdauereinheit erfasst.', test: s => s.activities >= 1 },
  { id: 'consistency_4w', name: 'Regelmäßig', desc: 'In 4 aufeinanderfolgenden Wochen trainiert.', test: s => s.consecutiveWeeks >= 4 },
  { id: 'explorer', name: 'Neugierig', desc: '15 verschiedene Übungen ausprobiert.', test: s => s.distinctExercises >= 15 },
  { id: 'mobility', name: 'Beweglich', desc: '5 Mobility-Einheiten.', test: s => s.mobility >= 5 },
  { id: 'comeback', name: 'Wieder da', desc: 'Nach mindestens 14 Tagen Pause zurückgekommen.', test: s => s.comebacks >= 1 },
  { id: 'social', name: 'Trainingspartner', desc: 'Ersten Freund hinzugefügt.', test: s => s.friends >= 1 }
];
