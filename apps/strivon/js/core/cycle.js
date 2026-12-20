// Zyklus-Tracking (Idee 29): Periodenbeginn/-ende, Symptome, Energie; Phasenschätzung aus deinem eigenen
// Mittelwert. Keine Verhütung, keine Fruchtbarkeitsvorhersage, keine Diagnose – nur eine grobe Orientierung
// fürs Training. Rein und deterministisch (in Node testbar). Fehlen Daten, gibt es keine Schätzung.

import { addDays, daysBetween, mean, sd, round } from './util.js';

export const CYCLE_VERSION = 'cycle-1.0';
export const PLAUSIBLE = [15, 60];   // Zykluslängen außerhalb gelten als Lücke/Eingabefehler und zählen nicht
export const MAX_CYCLES = 6;         // Mittelwert über die letzten bis zu 6 Zyklen
export const MID_OFFSET = 14;        // Zyklusmitte ≈ 14 Tage vor der nächsten Periode (Lehrbuchwert, individuell verschieden)

export const SYMPTOMS = [
  { k: 'cramps', name: 'Krämpfe' }, { k: 'headache', name: 'Kopfschmerzen' }, { k: 'back', name: 'Rückenschmerzen' },
  { k: 'breast', name: 'Brustspannen' }, { k: 'bloating', name: 'Blähbauch' }, { k: 'tired', name: 'Müdigkeit' },
  { k: 'mood', name: 'Stimmungstief' }, { k: 'sleep', name: 'Schlechter Schlaf' }, { k: 'cravings', name: 'Heißhunger' },
  { k: 'skin', name: 'Hautunreinheiten' }
];
export const FLOW = { light: 'leicht', medium: 'mittel', heavy: 'stark' };

export const PHASES = {
  menstruation: { name: 'Menstruation', short: 'Periode' },
  follicular: { name: 'Follikelphase', short: 'Follikel' },
  mid: { name: 'Zyklusmitte (ungefähr)', short: 'Mitte' },
  luteal: { name: 'Lutealphase', short: 'Luteal' }
};

export const DISCLAIMER = 'Grobe Schätzung aus deinen Einträgen – keine Verhütung, keine Fruchtbarkeits- oder Eisprungvorhersage, keine Diagnose. Bei starken Beschwerden, sehr unregelmäßigen oder ausbleibenden Perioden lass dich ärztlich beraten.';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function emptyCycle() { return { v: 1, periods: [], days: {}, settings: { typLen: null, typPeriod: null, showToday: true } }; }

/** Daten säubern: gültige Daten, sortiert, keine doppelten Starts, Ende nicht vor Start. */
export function normalize(data) {
  const d = { ...emptyCycle(), ...(data || {}) };
  d.settings = { ...emptyCycle().settings, ...(data?.settings || {}) };
  const seen = new Set();
  d.periods = (Array.isArray(d.periods) ? d.periods : [])
    .filter(p => p && DATE_RE.test(p.start) && !seen.has(p.start) && seen.add(p.start))
    .map(p => ({ ...p, end: p.end && DATE_RE.test(p.end) && p.end >= p.start ? p.end : null }))
    .sort((a, b) => a.start.localeCompare(b.start));
  d.days = d.days && typeof d.days === 'object' ? d.days : {};
  return d;
}

/** Längen zwischen aufeinanderfolgenden Periodenbeginnen. */
export function cycleLengths(data) {
  const ps = normalize(data).periods, out = [];
  for (let i = 1; i < ps.length; i++) {
    const len = daysBetween(ps[i - 1].start, ps[i].start);
    out.push({ start: ps[i - 1].start, next: ps[i].start, len, plausible: len >= PLAUSIBLE[0] && len <= PLAUSIBLE[1] });
  }
  return out;
}

/**
 * Kennzahlen: mittlere Zykluslänge (letzte bis zu 6 plausible Zyklen), Streuung, Periodendauer.
 * source: 'data' (aus Einträgen), 'own' (nur eigene Angabe in den Einstellungen) oder null (keine Schätzung).
 */
export function cycleStats(data) {
  const d = normalize(data);
  const lens = cycleLengths(d).filter(c => c.plausible).slice(-MAX_CYCLES).map(c => c.len);
  const ended = d.periods.filter(p => p.end).slice(-MAX_CYCLES).map(p => daysBetween(p.start, p.end) + 1).filter(n => n >= 1 && n <= 14);
  const own = d.settings.typLen >= PLAUSIBLE[0] && d.settings.typLen <= PLAUSIBLE[1] ? d.settings.typLen : null;
  const ownP = d.settings.typPeriod >= 1 && d.settings.typPeriod <= 14 ? d.settings.typPeriod : null;
  const len = lens.length ? mean(lens) : own;
  const periodLen = ended.length ? mean(ended) : ownP;
  return {
    n: lens.length, lengths: lens, mean: len == null ? null : round(len, 1), sd: lens.length >= 2 ? round(sd(lens), 1) : null,
    min: lens.length ? Math.min(...lens) : null, max: lens.length ? Math.max(...lens) : null,
    periodLen: periodLen == null ? null : round(periodLen, 1), periodSource: ended.length ? 'data' : ownP ? 'own' : null,
    source: lens.length ? 'data' : own ? 'own' : null,
    skipped: cycleLengths(d).filter(c => !c.plausible).length
  };
}

/** Periode, in deren Zyklus das Datum liegt (letzter Beginn ≤ Datum). */
export function periodFor(data, date) {
  const ps = normalize(data).periods; let cur = null;
  for (const p of ps) { if (p.start <= date) cur = p; else break; }
  return cur;
}

/**
 * Phase für ein Datum. Ergebnis: { day, phase|null, late, unknown, len, periodLen, inPeriod, confidence }.
 * - Menstruation: eingetragene Periode (Beginn bis Ende; ohne Ende: bis zur mittleren bzw. eigenen Dauer).
 * - Zyklusmitte ≈ Länge − 14 (± 2 Tage), davor Follikel-, danach Lutealphase. Ohne Länge keine Phase.
 * - „später als üblich“: Tag > Länge + max(3, 2·Streuung).
 */
export function phaseFor(data, date) {
  const d = normalize(data), st = cycleStats(d);
  const p = periodFor(d, date);
  if (!p) return { day: null, phase: null, unknown: true, reason: 'none' };
  const day = daysBetween(p.start, date) + 1;
  const len = st.mean;
  if (day > (len ? Math.max(len * 2, 60) : 60)) return { day, phase: null, unknown: true, reason: 'old', start: p.start };
  const pLen = p.end ? daysBetween(p.start, p.end) + 1 : null;
  const latest = d.periods[d.periods.length - 1].start === p.start;
  const assumedP = st.periodLen ? Math.round(st.periodLen) : null;
  // Ohne Ende: die neueste Periode läuft, bis du sie beendest (spätestens 10 Tage); ältere nutzen deine mittlere Dauer.
  const inPeriod = pLen != null ? day <= pLen : latest ? day <= 10 : assumedP != null ? day <= assumedP : (day === 1 ? true : null);
  const out = { day, start: p.start, len, periodLen: pLen ?? assumedP, inPeriod, ongoing: latest && !p.end && day <= 10, late: false, unknown: false, source: st.source,
    confidence: st.source === 'data' ? (st.n >= 3 ? 'mittel' : 'niedrig') : st.source === 'own' ? 'niedrig' : 'keine' };
  if (inPeriod == null && day <= 7) return { ...out, phase: null };
  if (inPeriod) return { ...out, phase: 'menstruation' };
  if (!len) return { ...out, phase: null };
  const lateAfter = len + Math.max(3, 2 * (st.sd || 0));
  if (day > lateAfter) return { ...out, phase: null, late: true };
  const mid = Math.round(len - MID_OFFSET);
  if (day < mid - 2) return { ...out, phase: 'follicular' };
  if (day <= mid + 2) return { ...out, phase: 'mid' };
  return { ...out, phase: 'luteal' };
}

/** Nächster Periodenbeginn (Schätzung mit Spanne). null, wenn keine Länge bekannt. */
export function nextStart(data, today) {
  const d = normalize(data), st = cycleStats(d);
  const p = periodFor(d, today);
  if (!p || !st.mean) return null;
  const date = addDays(p.start, Math.round(st.mean));
  const spread = st.source === 'own' ? 5 : st.n >= 3 ? Math.max(2, Math.round(st.sd || 0)) : 4;
  return { date, from: addDays(date, -spread), to: addDays(date, spread), spread, basis: st.source === 'data' ? st.n : 0, overdue: date < today };
}

/** Durchschnittliche Energie (1–5) je Phase aus deinen Tagesnotizen; nur Phasen mit ≥ 3 Einträgen. */
export function energyByPhase(data) {
  const d = normalize(data), acc = {};
  for (const [date, log] of Object.entries(d.days)) {
    if (!(log?.energy >= 1 && log.energy <= 5)) continue;
    const ph = phaseFor(d, date).phase; if (!ph) continue;
    (acc[ph] ||= []).push(log.energy);
  }
  const out = {};
  for (const [k, v] of Object.entries(acc)) if (v.length >= 3) out[k] = { mean: round(mean(v), 1), n: v.length };
  return out;
}

/** Häufigste Symptome je Phase (nur bei ≥ 3 Einträgen in der Phase). */
export function symptomsByPhase(data) {
  const d = normalize(data), acc = {};
  for (const [date, log] of Object.entries(d.days)) {
    const ph = phaseFor(d, date).phase; if (!ph || !log) continue;
    const a = acc[ph] ||= { days: 0, c: {} }; a.days++;
    for (const s of log.sym || []) a.c[s] = (a.c[s] || 0) + 1;
  }
  const out = {};
  for (const [k, a] of Object.entries(acc)) if (a.days >= 3) out[k] = Object.entries(a.c).sort((x, y) => y[1] - x[1]).slice(0, 3).map(([s, c]) => ({ k: s, share: c / a.days }));
  return out;
}

/** Sanfter Trainingshinweis für heute. Nie Verbote, nie Diagnosen. */
export function trainingHint(ph, log = null, personal = {}) {
  const lines = [];
  let title = 'Training nach Gefühl';
  if (ph?.phase === 'menstruation') {
    title = 'Periode: Training nach Gefühl';
    lines.push('Wenn du dich gut fühlst, spricht nichts gegen dein normales Training. Bei Krämpfen oder wenig Energie: Last oder Umfang etwas senken – lockere Bewegung tut vielen gut.');
  } else if (ph?.phase === 'follicular') {
    title = 'Gute Zeit für schwere Sätze – wenn es sich so anfühlt';
    lines.push('Manche fühlen sich in dieser Phase besonders leistungsfähig. Wenn das bei dir so ist, passen schwere Einheiten oder Bestwert-Versuche gut.');
  } else if (ph?.phase === 'mid') {
    lines.push('Trainiere wie geplant. Gründliches Aufwärmen schadet nie.');
  } else if (ph?.phase === 'luteal') {
    title = 'Auf Energie und Trinken achten';
    lines.push('Manche merken jetzt mehr Wärme, Durst, Heißhunger oder schlechteren Schlaf. Genug trinken; an Tagen mit wenig Energie ist eine leichtere Einheit völlig in Ordnung.');
  } else if (ph?.late) {
    title = 'Periode später als üblich';
    lines.push('Verschiebungen sind häufig, z. B. durch Stress, Schlaf, Reisen oder viel Training. Trainiere nach Gefühl. Wiederholt sich das oder bleibt die Periode länger aus, lass es ärztlich abklären.');
  } else {
    lines.push('Trainiere so, wie es sich heute richtig anfühlt.');
  }
  const sym = new Set(log?.sym || []);
  if ((log?.energy && log.energy <= 2) || sym.has('cramps') || sym.has('tired')) lines.push('Heute hast du wenig Energie oder Beschwerden eingetragen: Eine kürzere Einheit, Mobility oder ein lockerer Spaziergang sind eine gute Alternative.');
  const e = ph?.phase && personal[ph.phase];
  if (e) lines.push(`Deine Energie in dieser Phase bisher: Ø ${String(e.mean).replace('.', ',')}/5 (${e.n} Einträge).`);
  lines.push('Studien zeigen im Schnitt nur kleine Leistungsunterschiede zwischen den Phasen – dein Gefühl zählt mehr als der Kalender.');
  return { title, lines };
}

/** Für Zusammenhänge: true = Menstruation an diesem Tag, false = nicht, null = unbekannt. */
export function menstruationFn(data) {
  const d = normalize(data);
  if (!d.periods.length) return null;
  return date => { const ph = phaseFor(d, date); return ph.unknown || ph.day == null ? null : ph.inPeriod; };
}
