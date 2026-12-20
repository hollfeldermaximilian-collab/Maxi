// Recovery (Kap. 30): optionaler Score 0–100 nur bei ausreichender persönlicher Baseline.
// Explizite Inputs, Missing-Data-Regel, Version und Confidence. Keine medizinische Aussage.

import { mean, sd, addDays, clamp, round } from './util.js';

export const RECOVERY_VERSION = 'rec-1.0';
export const RECOVERY_INPUTS = [
  { k: 'hrv', name: 'HRV (ms)', dir: 1, w: 0.35 },
  { k: 'rhr', name: 'Ruhepuls (bpm)', dir: -1, w: 0.25 },
  { k: 'sleep_min', name: 'Schlafdauer', dir: 1, w: 0.25 },
  { k: 'readiness', name: 'Subjektive Bereitschaft (1–5)', dir: 1, w: 0.15 }
];
export const MIN_BASELINE_DAYS = 7;

/**
 * @param {Object<string,object>} metricsByDate  { 'YYYY-MM-DD': { hrv, rhr, sleep_min, readiness } }
 * @param {string} today
 * @param {{disabled?:string[]}} opts  vom Nutzer deaktivierte Inputs
 */
export function recoveryScore(metricsByDate, today, { disabled = [] } = {}) {
  const t = metricsByDate[today] || {};
  const used = [], missing = [];
  let zsum = 0, wsum = 0, baselineDays = 0;
  for (const inp of RECOVERY_INPUTS) {
    if (disabled.includes(inp.k)) continue;
    const hist = [];
    for (let i = 1; i <= 28; i++) { const v = metricsByDate[addDays(today, -i)]?.[inp.k]; if (v != null) hist.push(v); }
    const cur = t[inp.k];
    if (cur == null) { missing.push(inp.name + ' (heute fehlt)'); continue; }
    if (hist.length < MIN_BASELINE_DAYS) { missing.push(`${inp.name} (Baseline ${hist.length}/${MIN_BASELINE_DAYS} Tage)`); continue; }
    const m = mean(hist), s = Math.max(sd(hist) || 0, inp.k === 'readiness' ? 0.5 : m * 0.05);
    const z = clamp((cur - m) / s * inp.dir, -2.5, 2.5);
    zsum += z * inp.w; wsum += inp.w; baselineDays = Math.max(baselineDays, hist.length);
    used.push({ k: inp.k, name: inp.name, value: cur, baseline: round(m, 1), z: round(z, 2) });
  }
  const objective = used.filter(u => u.k !== 'readiness').length;
  if (!objective || wsum < 0.35) {
    return { status: 'insufficient', version: RECOVERY_VERSION, used, missing, message: 'Noch keine ausreichenden Daten für einen Recovery-Wert. Mindestens 7 Tage mit HRV oder Ruhepuls bzw. Schlaf nötig.' };
  }
  const z = zsum / wsum;
  const score = Math.round(clamp(50 + z * 18, 0, 100));
  const confidence = round(clamp(wsum * Math.min(1, baselineDays / 21), 0, 1), 2);
  const band = score >= 65 ? 'über deiner üblichen Basis' : score >= 40 ? 'im üblichen Bereich' : 'unter deiner üblichen Basis';
  const options = score >= 40
    ? ['Geplante Einheit wie vorgesehen', 'Bei schlechtem Gefühl: leichtere Variante']
    : ['Leichtere Einheit (weniger Sätze, mehr Reserve)', 'Mobility oder lockere Bewegung', 'Ruhetag – Plan bleibt flexibel'];
  return { status: 'ok', version: RECOVERY_VERSION, score, confidence, band, used, missing, options, note: 'Schätzung aus persönlichen Trends – kein medizinischer Zustand, keine Pflichtentscheidung.' };
}

/** Akute vs. chronische Trainingsbelastung (Session-RPE × Minuten), nur zur neutralen Trendanzeige. */
export function loadTrend(sessionsByDate, today) {
  let acute = 0, chronic = 0;
  for (let i = 0; i < 28; i++) {
    const v = sessionsByDate[addDays(today, -i)] || 0;
    if (i < 7) acute += v; chronic += v;
  }
  chronic = chronic / 4;
  if (chronic < 1) return { status: 'insufficient' };
  return { status: 'ok', acute, chronic: round(chronic), ratio: round(acute / chronic, 2) };
}
