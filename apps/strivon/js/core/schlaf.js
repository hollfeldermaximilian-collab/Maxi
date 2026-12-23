// Schlaf-Auswertung: Dauer, Regelmäßigkeit (Einschlafzeit), 7- und 30-Tage-Schnitt, Schlafdefizit zum eigenen Ziel,
// Schlaf nach Trainings- und Ruhetagen und daraus einfache Tipps – ohne Diagnose. Schlaf zählt zum Tag des Aufwachens
// (wie Apple Health und das Plugin). Rein, in Node testbar.
// Felder im Tages-Dokument metrics: sleep_min, sleep_q (1–5), sleep_start_min/sleep_end_min (Minuten ab Mitternacht des
// Aufwach-Tages; Einschlafen vor Mitternacht ist negativ, z. B. −60 = 23:00), sleep_deep_min, sleep_rem_min,
// sleep_core_min, sleep_awake_min (Phasen nur aus Apple Health).
import { addDays, mean, sd, round } from './util.js';

export const SCHLAF_ZIEL_STANDARD = 480;
export const SCHLAF_HINWEIS = 'Auswertung deiner eingetragenen bzw. aus Apple Health gelesenen Werte – keine Diagnose. Uhren schätzen Schlafphasen nur.';
/** Plugin-Feld → metrics-Feld (nur Details, die der Server nicht speichert; Dauer kommt über den Health-Abgleich). */
export const DETAIL_FELDER = {
  schlaf_beginn_min: 'sleep_start_min', schlaf_ende_min: 'sleep_end_min', schlaf_tief_min: 'sleep_deep_min',
  schlaf_rem_min: 'sleep_rem_min', schlaf_kern_min: 'sleep_core_min', schlaf_wach_min: 'sleep_awake_min'
};
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Uhrzeit „HH:MM“ aus Minuten (auch negativ = Vortag). */
export function uhrzeit(min) {
  if (min == null || !Number.isFinite(min)) return '–';
  const m = ((Math.round(min) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}
/** „7:45 h“ */
export function dauer(min) { return min == null ? '–' : `${Math.floor(min / 60)}:${String(Math.round(min % 60)).padStart(2, '0')} h`; }

/**
 * Einschlaf- und Aufwachzeit („HH:MM“) → Felder für den Aufwach-Tag. Einschlafen ab 12:00 gilt als Vorabend.
 * @returns {{sleep_start_min:number, sleep_end_min:number, sleep_min:number}|null}
 */
export function ausUhrzeiten(ein, auf) {
  const p = s => { const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(String(s || '').trim()); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
  let a = p(ein); const b = p(auf);
  if (a == null || b == null) return null;
  if (a >= 720) a -= 1440; // Vorabend
  if (a >= b) return null;
  const d = b - a;
  if (d < 30 || d > 1080) return null;
  return { sleep_start_min: a, sleep_end_min: b, sleep_min: d };
}

/** Schlaf-Details aus healthLesen() (res.tage) → { datum: {sleep_start_min, …} } – nur gültige Werte. */
export function schlafDetails(res) {
  const out = {};
  for (const t of Array.isArray(res?.tage) ? res.tage : []) {
    if (!t || !DAY.test(String(t.datum || ''))) continue;
    const v = {};
    for (const [von, nach] of Object.entries(DETAIL_FELDER)) {
      const x = Number(t[von]);
      if (t[von] == null || !Number.isFinite(x)) continue;
      const lim = von === 'schlaf_beginn_min' ? [-720, 840] : von === 'schlaf_ende_min' ? [0, 1440] : [0, 1440];
      if (x >= lim[0] && x <= lim[1]) v[nach] = Math.round(x);
    }
    if (Object.keys(v).length) out[t.datum] = v;
  }
  return out;
}

/** Nächte (Aufwach-Tag) der letzten `tage` Tage bis einschließlich `heute`, älteste zuerst. */
export function naechte(metricsByDate, heute, tage = 30) {
  const out = [];
  for (let i = tage - 1; i >= 0; i--) {
    const d = addDays(heute, -i), m = metricsByDate[d];
    if (m?.sleep_min != null && m.sleep_min > 0) out.push({ datum: d, min: m.sleep_min, q: m.sleep_q ?? null, start: m.sleep_start_min ?? null, ende: m.sleep_end_min ?? null, tief: m.sleep_deep_min ?? null, rem: m.sleep_rem_min ?? null, kern: m.sleep_core_min ?? null, wach: m.sleep_awake_min ?? null });
  }
  return out;
}

/** Regelmäßigkeit der Einschlafzeit (Streuung in Minuten) über die letzten 14 Nächte; ab 3 Nächten. */
export function regelmaessigkeit(liste) {
  const s = liste.slice(-14).map(n => n.start).filter(v => v != null);
  if (s.length < 3) return null;
  const streu = Math.round(sd(s));
  return { streuung: streu, n: s.length, mitte: Math.round(mean(s)), label: streu <= 30 ? 'sehr regelmäßig' : streu <= 60 ? 'regelmäßig' : 'unregelmäßig' };
}

/**
 * Gesamtauswertung.
 * @param {object} o { metricsByDate, heute, ziel (Minuten), trainingsTage: Set<'JJJJ-MM-TT'> erledigter Trainingstage }
 */
export function schlafAuswertung({ metricsByDate = {}, heute, ziel = SCHLAF_ZIEL_STANDARD, trainingsTage = new Set() } = {}) {
  const n30 = naechte(metricsByDate, heute, 30), n7 = n30.filter(n => n.datum > addDays(heute, -7));
  const letzte = n30.length && n30[n30.length - 1].datum >= addDays(heute, -1) ? n30[n30.length - 1] : null;
  const schnitt = l => (l.length ? Math.round(mean(l.map(n => n.min))) : null);
  const defizit = n7.length ? Math.round(n7.reduce((a, n) => a + Math.max(0, ziel - n.min), 0)) : null;
  const reg = regelmaessigkeit(n30);
  // Nacht nach einem Trainingstag (Training am Vortag des Aufwachens) gegen Nacht nach einem Ruhetag
  const nach = [], ruhe = [];
  for (const n of n30) (trainingsTage.has(addDays(n.datum, -1)) ? nach : ruhe).push(n.min);
  const training = nach.length >= 3 && ruhe.length >= 3
    ? { nachTraining: Math.round(mean(nach)), nachRuhe: Math.round(mean(ruhe)), n: [nach.length, ruhe.length], diff: Math.round(mean(nach) - mean(ruhe)) }
    : { zuWenig: true, n: [nach.length, ruhe.length] };
  const phasen = letzte && (letzte.tief != null || letzte.rem != null || letzte.kern != null) ? { tief: letzte.tief, rem: letzte.rem, kern: letzte.kern, wach: letzte.wach } : null;
  const qs = n7.map(n => n.q).filter(v => v != null);
  const r = {
    letzte, phasen, schnitt7: schnitt(n7), n7: n7.length, schnitt30: schnitt(n30), n30: n30.length,
    ziel, defizit, regel: reg, training, qualitaet7: qs.length ? round(mean(qs), 1) : null
  };
  r.tipps = schlafTipps(r);
  return r;
}

/** Einfache, allgemeine Hinweise aus der Auswertung (keine Diagnose, keine Medikamente). */
export function schlafTipps(r) {
  const t = [];
  if (!r.n30) return ['Trag ein paar Nächte ein oder verbinde Apple Health – dann gibt es hier deine Auswertung.'];
  if (r.schnitt7 != null && r.n7 >= 3 && r.schnitt7 < r.ziel - 45) t.push(`Im Schnitt ${dauer(r.schnitt7)} – rund ${Math.round((r.ziel - r.schnitt7) / 15) * 15} min unter deinem Ziel. Ein früherer Start ins Bett hilft meist mehr als Ausschlafen am Wochenende.`);
  if (r.regel?.label === 'unregelmäßig') t.push(`Deine Einschlafzeit schwankt um etwa ±${r.regel.streuung} min. Feste Zeiten – vor allem eine feste Aufstehzeit – machen das Einschlafen oft leichter.`);
  if (r.training && !r.training.zuWenig && r.training.diff <= -30) t.push('Nach Trainingstagen schläfst du kürzer. Späte, harte Einheiten etwas früher legen oder danach bewusst runterfahren kann helfen.');
  if (r.training && !r.training.zuWenig && r.training.diff >= 30) t.push('Nach Trainingstagen schläfst du länger – dein Körper holt sich die Erholung. Plan dafür genug Zeit ein.');
  if (r.qualitaet7 != null && r.qualitaet7 < 2.5) t.push('Du bewertest deinen Schlaf zuletzt eher schlecht. Kühl, dunkel und ruhig schlafen, Koffein eher vormittags.');
  if (!t.length) t.push('Weiter so – dein Schlaf sieht in den eingetragenen Nächten stabil aus.');
  t.push('Anhaltende Schlafprobleme, Schnarchen mit Atemaussetzern oder starke Tagesmüdigkeit bitte ärztlich abklären lassen.');
  return t;
}
