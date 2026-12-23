// Erholungs-Wert 0–100 für heute: Schlaf der letzten Nacht, Herz (HRV/Ruhepuls gegen die eigene Basis, core/recovery.js)
// und Trainingsbelastung der letzten drei Tage im Verhältnis zu den letzten vier Wochen; dazu, falls eingetragen, die
// gefühlte Bereitschaft. Jeder Baustein wird offen ausgewiesen; fehlt einer, steht dort, warum und wie er dazukommt.
// Eigene Schätzung aus persönlichen Trends – keine Diagnose, keine Pflicht. Rein (ohne DOM/Store), in Node testbar.
import { addDays, clamp, round } from './util.js';
import { recoveryScore, MIN_BASELINE_DAYS } from './recovery.js';

export const ERHOLUNG_VERSION = 'erh-1.0';
export const ERHOLUNG_HINWEIS = 'Schätzung aus deinen eigenen Werten – keine Diagnose und keine Pflicht. Wie du dich fühlst, zählt mehr als die Zahl.';
/** Bausteine mit Gewicht (fehlende fallen heraus, die übrigen werden neu gewichtet). */
export const BAUSTEINE = [
  { k: 'schlaf', name: 'Schlaf', w: 0.35 },
  { k: 'herz', name: 'Herz (HRV/Ruhepuls)', w: 0.35 },
  { k: 'last', name: 'Trainingsbelastung', w: 0.30 },
  { k: 'gefuehl', name: 'Gefühlte Bereitschaft', w: 0.10 }
];
/** Annahmen ohne eingetragene Anstrengung (RPE 1–10). */
export const RPE_STANDARD = { kraft: 5, ausdauer: 4 };
const LAST_MIN_TAG = 120; // Untergrenze für den 4-Wochen-Tagesschnitt (RPE × Minuten), damit wenige Einheiten nicht übertreiben

/**
 * Trainingslast je Tag (Anstrengung × Minuten).
 * @param {object[]} sessions erledigte Einheiten {date, rpe?}
 * @param {object[]} activities Ausdaueraktivitäten {date, duration_sec, rpe?}
 * @param {(s:object)=>number} minutenVon Dauer einer Einheit in Minuten
 * @returns {{byDate:Object<string,number>, angenommen:number, anzahl:number}}
 */
export function trainingslast(sessions = [], activities = [], minutenVon = () => 0) {
  const byDate = {};
  let angenommen = 0, anzahl = 0;
  const add = (d, v) => { if (d && v > 0) byDate[d] = (byDate[d] || 0) + v; };
  for (const s of sessions) {
    if (!s?.date || (s.status && s.status !== 'done')) continue;
    const min = Number(minutenVon(s)) || 0; if (min <= 0) continue;
    const rpe = Number(s.rpe) > 0 ? Number(s.rpe) : (angenommen++, RPE_STANDARD.kraft);
    add(s.date, rpe * min); anzahl++;
  }
  for (const a of activities) {
    if (!a?.date || !(a.duration_sec > 0)) continue;
    const rpe = Number(a.rpe) > 0 ? Number(a.rpe) : (angenommen++, RPE_STANDARD.ausdauer);
    add(a.date, rpe * a.duration_sec / 60); anzahl++;
  }
  return { byDate, angenommen, anzahl };
}

/** Schlafdauer → 0…1: 7–9 h voll, darunter linear bis 4 h auf 0, über 9 h leicht weniger (höchstens −20 %). */
export function schlafWert(min) {
  if (min == null || !(min >= 0)) return null;
  if (min <= 240) return 0;
  if (min < 420) return round((min - 240) / 180, 3);
  if (min <= 540) return 1;
  return round(Math.max(0.8, 1 - (min - 540) / 300), 3);
}

/** Belastung → 0…1: ohne Belastung 1, übliche Belastung 0,75, doppelt so viel wie üblich 0,25. */
export function lastWert(letzte3, schnittTag) {
  const ratio = letzte3 / (1.75 * Math.max(schnittTag, LAST_MIN_TAG));
  return { wert: round(clamp(1.25 - 0.5 * ratio, 0, 1), 3), ratio: round(ratio, 2) };
}

const fmtH = m => `${Math.floor(m / 60)}:${String(Math.round(m % 60)).padStart(2, '0')} h`;

/**
 * Erholungs-Wert für `heute`.
 * @param {object} o
 * @param {Object<string,object>} o.metricsByDate Tageswerte { 'JJJJ-MM-TT': {sleep_min, hrv, rhr, readiness} }
 * @param {Object<string,number>} o.lastByDate Trainingslast je Tag (trainingslast().byDate)
 * @param {boolean} o.hatTrainings gibt es überhaupt erfasste Trainings (sonst fehlt der Baustein statt „ausgeruht“)
 * @param {string} o.heute
 * @param {string[]} o.disabled abgeschaltete Eingaben (meta recoveryDisabled: 'all', 'hrv', 'rhr', 'sleep_min', 'readiness')
 * @returns {{status:'ok'|'insufficient'|'off', score?, empfehlung?, teile, fehlt, abdeckung?, hinweis, version}}
 */
export function erholungsWert({ metricsByDate = {}, lastByDate = {}, hatTrainings = false, heute, disabled = [] } = {}) {
  const base = { version: ERHOLUNG_VERSION, hinweis: ERHOLUNG_HINWEIS };
  if (disabled.includes('all')) return { ...base, status: 'off', teile: [], fehlt: [] };
  const t = metricsByDate[heute] || {};
  const teile = [], fehlt = [];
  const B = Object.fromEntries(BAUSTEINE.map(b => [b.k, b]));

  // Schlaf der letzten Nacht (zählt zum Tag des Aufwachens)
  if (!disabled.includes('sleep_min')) {
    const v = schlafWert(t.sleep_min);
    if (v == null) fehlt.push({ k: 'schlaf', name: B.schlaf.name, warum: 'Für heute ist kein Schlaf eingetragen.', wie: 'Schlaf eintragen oder Apple Health bzw. eine Uhr verbinden.' });
    else {
      const prev = [];
      for (let i = 1; i <= 7; i++) { const m = metricsByDate[addDays(heute, -i)]?.sleep_min; if (m != null) prev.push(m); }
      const schnitt = prev.length >= 3 ? prev.reduce((a, b) => a + b, 0) / prev.length : null;
      teile.push({
        k: 'schlaf', name: B.schlaf.name, w: B.schlaf.w, wert: v, roh: t.sleep_min,
        text: `${fmtH(t.sleep_min)} letzte Nacht${schnitt != null ? ` (7-Tage-Schnitt ${fmtH(schnitt)})` : ''}. 7–9 h zählen voll, unter 4 h gar nicht.`
      });
    }
  }

  // Herz: HRV und Ruhepuls gegen die eigene 28-Tage-Basis (Methode aus core/recovery.js)
  const herzAus = ['hrv', 'rhr'].filter(k => disabled.includes(k));
  if (herzAus.length < 2) {
    const r = recoveryScore(metricsByDate, heute, { disabled: ['sleep_min', 'readiness', ...herzAus] });
    const used = (r.used || []).filter(u => u.k === 'hrv' || u.k === 'rhr');
    if (!used.length) {
      const grund = (r.missing || []).filter(m => /HRV|Ruhepuls/.test(m));
      fehlt.push({
        k: 'herz', name: B.herz.name, warum: grund.length ? grund.join(' · ') : 'Keine HRV- oder Ruhepuls-Werte.',
        wie: `Ab ${MIN_BASELINE_DAYS} Tagen mit Werten (Apple Health, Uhr oder von Hand) kommt dieser Baustein dazu.`
      });
    } else {
      const W = { hrv: 0.35, rhr: 0.25 };
      const z = used.reduce((a, u) => a + u.z * W[u.k], 0) / used.reduce((a, u) => a + W[u.k], 0);
      const v = round(clamp(0.7 + 0.15 * z, 0, 1), 3);
      const txt = used.map(u => `${u.k === 'hrv' ? 'HRV' : 'Ruhepuls'} ${Math.round(u.value)} ${u.k === 'hrv' ? 'ms' : 'bpm'} (Basis ${Math.round(u.baseline)})`).join(', ');
      teile.push({ k: 'herz', name: B.herz.name, w: B.herz.w, wert: v, z: round(z, 2), text: `${txt}. Auf deiner Basis = 70 %; besser als üblich mehr, schlechter weniger.` });
    }
  }

  // Trainingsbelastung: gestern voll, vorgestern halb, davor ein Viertel – im Vergleich zum 4-Wochen-Tagesschnitt
  if (!hatTrainings) fehlt.push({ k: 'last', name: B.last.name, warum: 'Noch keine Trainings erfasst.', wie: 'Sobald du Einheiten oder Aktivitäten erfasst, zählt die Belastung mit.' });
  else {
    const L = i => lastByDate[addDays(heute, -i)] || 0;
    const letzte3 = L(1) + 0.5 * L(2) + 0.25 * L(3);
    let summe = 0; for (let i = 1; i <= 28; i++) summe += L(i);
    const schnitt = summe / 28;
    const { wert, ratio } = lastWert(letzte3, schnitt);
    teile.push({
      k: 'last', name: B.last.name, w: B.last.w, wert, ratio,
      text: !summe ? 'Keine Trainings in den letzten 4 Wochen – voll ausgeruht.'
        : `Letzte 3 Tage ${ratio < 0.8 ? 'weniger als' : ratio <= 1.25 ? 'etwa wie' : 'mehr als'} dein Schnitt der letzten 4 Wochen (Faktor ${String(ratio).replace('.', ',')}).`
    });
  }

  // Gefühlte Bereitschaft 1–5 (optional, nur wenn heute eingetragen)
  if (!disabled.includes('readiness') && t.readiness != null && t.readiness >= 1 && t.readiness <= 5) {
    teile.push({ k: 'gefuehl', name: B.gefuehl.name, w: B.gefuehl.w, wert: round((t.readiness - 1) / 4, 3), text: `Heute ${t.readiness} von 5 eingetragen.` });
  }

  const objektiv = teile.filter(x => x.k !== 'gefuehl').length;
  if (objektiv < 2) return { ...base, status: 'insufficient', teile, fehlt, message: 'Für einen Erholungs-Wert fehlen noch Daten: mindestens zwei von Schlaf, Herz (HRV/Ruhepuls) und Trainingsbelastung.' };
  const wsum = teile.reduce((a, x) => a + x.w, 0);
  const score = Math.round(100 * teile.reduce((a, x) => a + x.w * x.wert, 0) / wsum);
  for (const x of teile) x.anteil = round(x.w / wsum, 2);
  const abdeckung = round(wsum / BAUSTEINE.reduce((a, b) => a + b.w, 0), 2);
  return { ...base, status: 'ok', score, empfehlung: empfehlung(score), teile, fehlt, abdeckung };
}

/** Empfehlung zum Wert: hart (≥ 70), normal (45–69), locker (< 45). */
export function empfehlung(score) {
  if (score >= 70) return { k: 'hart', titel: 'Heute darf es hart werden', text: 'Gute Voraussetzungen – ideal für eine fordernde Einheit oder einen Leistungstest.' };
  if (score >= 45) return { k: 'normal', titel: 'Normal trainieren', text: 'Plan wie vorgesehen. Bei schlechtem Gefühl lieber eine Stufe leichter.' };
  return { k: 'locker', titel: 'Heute eher locker', text: 'Leichtere Einheit, Technik, Mobility oder ein Spaziergang – ein Ruhetag ist auch in Ordnung.' };
}
