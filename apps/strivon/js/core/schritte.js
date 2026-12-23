// Schritte-Ziel: Tagesziel (Standard 8.000, einstellbar unter prefs.stepGoal), Wochenübersicht und die Erinnerung am
// Abend, wenn das Ziel noch weit weg ist (lokale Mitteilung der iOS-App, geplant über core/erinnerungen.js).
// Die Erinnerung wird beim Öffnen der App geplant; der Text nennt deshalb ehrlich den Stand beim letzten Abgleich.
// Rein, in Node testbar.
import { addDays } from './util.js';

export const SCHRITTE_STANDARD = 8000;
export const ZIELE = [5000, 6000, 8000, 10000, 12000, 15000];
export const ERINNERUNG_STANDARD = Object.freeze({ an: true, zeit: '19:00', schwelle: 0.6 });
const ZEIT = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** Gültiges Tagesziel (1.000–100.000), sonst der Standard. */
export function schrittZiel(v) {
  const g = Number(v);
  return v != null && v !== '' && Number.isFinite(g) && g >= 1000 && g <= 100000 ? Math.round(g) : SCHRITTE_STANDARD;
}

/** Einstellungen der Abend-Erinnerung (prefs.stepReminder) mit Standardwerten. */
export function erinnerungEinstellung(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  return {
    an: typeof r.an === 'boolean' ? r.an : ERINNERUNG_STANDARD.an,
    zeit: typeof r.zeit === 'string' && ZEIT.test(r.zeit) ? r.zeit : ERINNERUNG_STANDARD.zeit,
    schwelle: Number(r.schwelle) > 0 && Number(r.schwelle) < 1 ? Number(r.schwelle) : ERINNERUNG_STANDARD.schwelle
  };
}

/** Letzte `tage` Tage bis heute: [{date, steps|null, erreicht}], älteste zuerst. */
export function schritteVerlauf(metricsByDate, heute, ziel, tage = 7) {
  const out = [];
  for (let i = tage - 1; i >= 0; i--) {
    const d = addDays(heute, -i), s = metricsByDate[d]?.steps;
    const v = s != null && Number.isFinite(Number(s)) ? Math.round(Number(s)) : null;
    out.push({ date: d, steps: v, erreicht: v != null && v >= ziel });
  }
  return out;
}

/** Kennzahlen einer Liste aus schritteVerlauf: Schnitt (nur Tage mit Wert), Tage mit Ziel, Tage mit Wert. */
export function schritteStats(liste) {
  const mit = liste.filter(x => x.steps != null);
  return { schnitt: mit.length ? Math.round(mit.reduce((a, x) => a + x.steps, 0) / mit.length) : null, erreicht: mit.filter(x => x.erreicht).length, tage: mit.length };
}

/**
 * Abend-Erinnerung für heute (oder null): nur wenn heute schon Schritte erfasst sind, das Ziel zu weniger als `schwelle`
 * erreicht ist, die Uhrzeit noch kommt und nicht in der Ruhezeit liegt.
 * @param {object} e erinnerungEinstellung()
 * @param {object} ctx { heute, minuteJetzt, schritteHeute, ziel, inRuhezeit(min) => bool }
 */
export function schritteMitteilung(e, { heute, minuteJetzt = 0, schritteHeute = null, ziel = SCHRITTE_STANDARD, inRuhezeit = () => false } = {}) {
  if (!e?.an || !heute || schritteHeute == null || !Number.isFinite(Number(schritteHeute))) return null;
  const s = Math.round(Number(schritteHeute));
  if (s >= ziel * e.schwelle) return null;
  const [, hh, mm] = e.zeit.match(ZEIT);
  const min = Number(hh) * 60 + Number(mm);
  if (min <= minuteJetzt || inRuhezeit(min)) return null;
  const fmt = n => n.toLocaleString('de-DE');
  return {
    id: `st.${heute}`, titel: 'Noch ein paar Schritte?', stunde: Number(hh), minute: Number(mm), datum: heute, ziel: 'schritte',
    text: `Beim letzten Abgleich: ${fmt(s)} von ${fmt(ziel)} Schritten. Ein kurzer Spaziergang bringt dich näher ans Ziel.`
  };
}
