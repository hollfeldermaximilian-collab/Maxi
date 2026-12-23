// Monatsbericht: Zusammenfassung eines Kalendermonats aus den eigenen Daten – Trainings, Minuten, Bestleistungen,
// Gewicht und Maße, Essen-Schnitt, Schlaf, Schritte – mit Vergleich zum Monat davor und einem Coach-Text aus einer
// Vorlage (die KI-Fassung schreibt die Ansicht nur aus diesen Zahlen). Alles lokal berechnet. Rein, in Node testbar.
import { MASSE, aenderungIm } from './masse.js';

const MONATE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const YM = /^(\d{4})-(\d{2})$/;
const r1 = v => Math.round(v * 10) / 10;
const fmt = (v, d = 0) => Number(v).toLocaleString('de-DE', { maximumFractionDigits: d, minimumFractionDigits: 0 });

/** 'JJJJ-MM' eines Datums. */
export const monatVon = datum => String(datum).slice(0, 7);
/** Monat davor / danach. */
export function monatPlus(ym, n) {
  const m = YM.exec(ym); if (!m) return null;
  const i = Number(m[1]) * 12 + Number(m[2]) - 1 + n;
  return `${Math.floor(i / 12)}-${String(i % 12 + 1).padStart(2, '0')}`;
}
export const vormonat = heute => monatPlus(monatVon(heute), -1);
/** {von, bis, tage} eines Monats. */
export function monatsTage(ym) {
  const m = YM.exec(ym); if (!m) return null;
  const tage = new Date(Date.UTC(Number(m[1]), Number(m[2]), 0)).getUTCDate();
  return { von: `${ym}-01`, bis: `${ym}-${String(tage).padStart(2, '0')}`, tage };
}
export function monatsName(ym) { const m = YM.exec(ym); return m ? `${MONATE[Number(m[2]) - 1]} ${m[1]}` : ym; }

/** Zeigt die Startseite den Bericht? In der ersten Woche des Monats, solange der Vormonat nicht angesehen wurde. */
export function faellig(heute, gesehen) {
  return Number(String(heute).slice(8, 10)) <= 7 && gesehen !== vormonat(heute);
}

/** Kennzahlen der Trainings eines Monats. */
function trainings(ym, sessions, activities, minutenVon) {
  const { von, bis } = monatsTage(ym);
  const im = d => d && d >= von && d <= bis;
  const s = (sessions || []).filter(x => x?.status === 'done' && im(x.date));
  const a = (activities || []).filter(x => im(x?.date));
  const minS = s.reduce((t, x) => t + (Number(minutenVon(x)) || 0), 0);
  const minA = a.reduce((t, x) => t + (Number(x.duration_sec) || 0) / 60, 0);
  const km = a.reduce((t, x) => t + (Number(x.distance_m) || 0) / 1000, 0);
  const tage = new Set([...s, ...a].map(x => x.date));
  return { kraft: s.length, ausdauer: a.length, anzahl: s.length + a.length, minuten: Math.round(minS + minA), km: r1(km), aktiveTage: tage.size };
}

/** Allgemeine Änderung eines Tageswerts (z. B. Gewicht) im Monat: letzter Wert im Monat gegen den letzten davor. */
function wertAenderung(metrics, key, von, bis, [lo, hi]) {
  const pts = (metrics || []).map(m => ({ date: m?.date || m?.id, v: Number(m?.[key]) }))
    .filter(p => p.date && Number.isFinite(p.v) && p.v >= lo && p.v <= hi).sort((a, b) => a.date.localeCompare(b.date));
  const drin = pts.filter(p => p.date >= von && p.date <= bis);
  if (!drin.length) return null;
  const vorher = pts.filter(p => p.date < von).pop() || null;
  const start = vorher || drin[0], end = drin[drin.length - 1];
  return { start, end, diff: start === end ? null : r1(end.v - start.v), n: drin.length };
}

/**
 * Bericht eines Monats.
 * @param {object} o
 * @param {string} o.ym 'JJJJ-MM'
 * @param {object[]} o.sessions, o.activities, o.metrics
 * @param {Object<string,{kcal:number|null, protein:number|null}>} o.essen Tagessummen der erfassten Tage
 * @param {object[]} o.rekorde aktuelle Bestleistungen (core/rekorde.js meineRekorde) – optional
 * @param {(s:object)=>number} o.minutenVon Dauer einer Krafteinheit in Minuten
 * @param {number} o.schrittZiel
 * @param {boolean} o.zeigeGewicht Gewicht nur, wenn die Person es sehen möchte (prefs.showWeight)
 */
export function monatsbericht({ ym, sessions = [], activities = [], metrics = [], essen = {}, rekorde = [], minutenVon = () => 0, schrittZiel = 8000, zeigeGewicht = true } = {}) {
  const t = monatsTage(ym); if (!t) return null;
  const { von, bis } = t;
  const tr = trainings(ym, sessions, activities, minutenVon);
  const vor = trainings(monatPlus(ym, -1), sessions, activities, minutenVon);
  const rek = (rekorde || []).filter(r => r?.datum >= von && r.datum <= bis).map(r => ({ name: r.name, art: r.art, wert: r.wert, datum: r.datum }));
  const imMonat = (metrics || []).filter(m => { const d = m?.date || m?.id; return d >= von && d <= bis; });
  const schlaf = imMonat.map(m => Number(m.sleep_min)).filter(v => Number.isFinite(v) && v > 0);
  const schritte = imMonat.map(m => Number(m.steps)).filter(v => Number.isFinite(v) && v > 0);
  const masse = [];
  for (const [k, name] of MASSE) { const a = aenderungIm(metrics, k, von, bis); if (a && a.diff != null) masse.push({ k, name, ...a }); }
  const eTage = Object.entries(essen || {}).filter(([d, v]) => d >= von && d <= bis && v && Number(v.kcal) > 0);
  const pTage = eTage.filter(([, v]) => Number(v.protein) > 0);
  const r = {
    ym, name: monatsName(ym), von, bis, tage: t.tage,
    training: { ...tr, vorher: { anzahl: vor.anzahl, minuten: vor.minuten } },
    rekorde: rek,
    gewicht: zeigeGewicht ? wertAenderung(metrics, 'weight', von, bis, [25, 400]) : null,
    masse,
    essen: eTage.length ? { tage: eTage.length, kcal: Math.round(eTage.reduce((a, [, v]) => a + Number(v.kcal), 0) / eTage.length), protein: pTage.length ? Math.round(pTage.reduce((a, [, v]) => a + Number(v.protein), 0) / pTage.length) : null } : null,
    schlaf: schlaf.length ? { naechte: schlaf.length, schnitt: Math.round(schlaf.reduce((a, b) => a + b, 0) / schlaf.length) } : null,
    schritte: schritte.length ? { tage: schritte.length, schnitt: Math.round(schritte.reduce((a, b) => a + b, 0) / schritte.length), zielTage: schritte.filter(v => v >= schrittZiel).length, ziel: schrittZiel } : null
  };
  r.leer = !tr.anzahl && !rek.length && !r.gewicht && !masse.length && !r.essen && !r.schlaf && !r.schritte;
  r.coach = coachVorlage(r);
  return r;
}

const dauerH = min => `${Math.floor(min / 60)}:${String(Math.round(min % 60)).padStart(2, '0')} h`;

/** Coach-Text ohne KI: nur Sätze, für die es Daten gibt; neutral bei Gewicht, keine Diät- oder Gesundheitsvorgaben. */
export function coachVorlage(r) {
  if (!r || r.leer) return { text: 'Für diesen Monat gibt es noch keine Einträge. Sobald du trainierst oder Werte erfasst, entsteht hier dein Bericht.', fokus: null };
  const s = [], tr = r.training, mon = r.name.split(' ')[0];
  if (tr.anzahl) {
    const v = tr.vorher.anzahl;
    const cmp = v ? (tr.anzahl > v ? ` – ${tr.anzahl - v} mehr als im Monat davor` : tr.anzahl < v ? ` – ${v - tr.anzahl} weniger als im Monat davor` : ' – genauso viele wie im Monat davor') : '';
    s.push(`Im ${mon} hast du ${tr.anzahl} ${tr.anzahl === 1 ? 'Training' : 'Trainings'} an ${tr.aktiveTage} ${tr.aktiveTage === 1 ? 'Tag' : 'Tagen'} erfasst, zusammen ${dauerH(tr.minuten)}${cmp}.`);
  } else s.push(`Im ${mon} ist kein Training erfasst.`);
  if (r.rekorde.length) s.push(`${r.rekorde.length === 1 ? 'Eine neue Bestleistung' : `${r.rekorde.length} neue Bestleistungen`}, zum Beispiel bei ${r.rekorde[0].name}.`);
  if (r.gewicht?.diff != null) s.push(`Dein Gewicht hat sich um ${r.gewicht.diff > 0 ? '+' : r.gewicht.diff < 0 ? '−' : '±'}${fmt(Math.abs(r.gewicht.diff), 1)} kg verändert.`);
  if (r.schlaf) s.push(`Geschlafen hast du im Schnitt ${dauerH(r.schlaf.schnitt)} (${r.schlaf.naechte} ${r.schlaf.naechte === 1 ? 'Nacht' : 'Nächte'} erfasst).`);
  if (r.schritte) s.push(`Im Schnitt ${fmt(r.schritte.schnitt)} Schritte am Tag, an ${r.schritte.zielTage} von ${r.schritte.tage} Tagen Ziel erreicht.`);
  let fokus;
  if (tr.anzahl < 4) fokus = 'Regelmäßigkeit: zwei feste Trainingstage pro Woche reichen für den Anfang.';
  else if (r.schlaf && r.schlaf.schnitt < 420) fokus = 'Schlaf: eine halbe Stunde früher ins Bett bringt oft mehr als ein zusätzliches Training.';
  else if (r.schritte && r.schritte.schnitt < r.schritte.ziel) fokus = 'Alltagsbewegung: kurze Spaziergänge bringen dich näher an dein Schrittziel.';
  else fokus = 'Dranbleiben: Halte deinen Rhythmus und steigere dich in kleinen Schritten.';
  s.push(`Fokus für den nächsten Monat – ${fokus}`);
  return { text: s.join(' '), fokus };
}

/** Kompakte Zahlen für die KI (keine Namen, keine Notizen, keine Fotos). */
export function berichtFuerKI(r) {
  return {
    monat: r.name, trainings: r.training.anzahl, kraft: r.training.kraft, ausdauer: r.training.ausdauer, minuten: r.training.minuten,
    km: r.training.km || undefined, aktive_tage: r.training.aktiveTage, vormonat: r.training.vorher,
    bestleistungen: r.rekorde.slice(0, 5).map(x => x.name), gewicht_diff_kg: r.gewicht?.diff ?? undefined,
    masse_diff_cm: r.masse.length ? Object.fromEntries(r.masse.map(m => [m.name, m.diff])) : undefined,
    essen: r.essen || undefined, schlaf_schnitt_min: r.schlaf?.schnitt, schlaf_naechte: r.schlaf?.naechte,
    schritte: r.schritte || undefined
  };
}

/** Zeilen für die Teilen-Karte (Bild): nur, was es gibt. Gewicht und Essen bleiben privat und stehen nicht auf der Karte. */
export function kartenZeilen(r) {
  const z = [];
  if (r.training.anzahl) z.push([`${r.training.anzahl}`, r.training.anzahl === 1 ? 'Training' : 'Trainings'], [dauerH(r.training.minuten), 'Trainingszeit']);
  if (r.training.km) z.push([`${fmt(r.training.km, 1)} km`, 'Ausdauer']);
  if (r.rekorde.length) z.push([`${r.rekorde.length}`, r.rekorde.length === 1 ? 'Bestleistung' : 'Bestleistungen']);
  if (r.training.aktiveTage) z.push([`${r.training.aktiveTage}`, 'aktive Tage']);
  if (r.schritte) z.push([fmt(r.schritte.schnitt), 'Schritte / Tag']);
  if (r.schlaf) z.push([dauerH(r.schlaf.schnitt), 'Schlaf / Nacht']);
  return z.slice(0, 6);
}
