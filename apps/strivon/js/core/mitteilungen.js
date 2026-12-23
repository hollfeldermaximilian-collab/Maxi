// Mitteilungen: Einstellungen (meta/mitteilungen, synchronisiert – der Server liest dieselben Werte, strivon_api/push.py)
// und die lokalen Erinnerungen der iOS-App für Training, Essen, Wasser und Wochenfazit (geplant über dasselbe Plugin wie
// die Nahrungsergänzung, core/erinnerungen.js). Rein, ohne DOM und Store – in Node testbar.
import { addDays, weekdayMon0 } from './util.js';

const ZEIT = /^([01]\d|2[0-3]):([0-5]\d)$/;
/** Kategorien in der Reihenfolge der Einstellungen: [Schlüssel, Titel, Beschreibung]. */
export const KATEGORIEN = [
  ['chat', 'Nachrichten', 'Neue Nachrichten in deinen Chats'],
  ['freunde', 'Freundschaftsanfragen', 'Neue Anfragen und angenommene Anfragen'],
  ['gruppen', 'Gruppen', 'Wenn dich jemand zu einer Gruppe hinzufügt'],
  ['training', 'Training', 'Kurz vor deiner geplanten Trainingszeit'],
  ['essen', 'Essen eintragen', 'Abends, wenn heute noch nichts eingetragen ist'],
  ['wasser', 'Wasser', 'Ein paar Mal am Tag, bis dein Ziel erreicht ist'],
  ['supps', 'Nahrungsergänzung', 'Zu den Uhrzeiten, die du je Eintrag einstellst'],
  ['wochenfazit', 'Wochenfazit', 'Sonntags: deine Woche in drei Sätzen']
];
export const STANDARD = Object.freeze({
  chat: true, freunde: true, gruppen: true, training: true, essen: true, wasser: false, supps: true, wochenfazit: true,
  vorschau: false, ruhe: { an: true, von: '22:00', bis: '07:00' },
  trainingVorlauf: 30, essenZeit: '19:30', wasserZeiten: ['11:00', '15:00', '18:00'], fazitZeit: '18:00'
});
export const VORLAUF = [0, 15, 30, 60];

const zeit = (v, d) => (typeof v === 'string' && ZEIT.test(v) ? v : d);
const minuten = t => { const [, h, m] = t.match(ZEIT); return Number(h) * 60 + Number(m); };
const hhmm = n => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;

/** Gespeicherte Einstellungen mit Standardwerten ergänzen und prüfen (unbekannte Werte fallen auf den Standard). */
export function einstellungen(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const out = {};
  for (const [k] of KATEGORIEN) out[k] = typeof r[k] === 'boolean' ? r[k] : STANDARD[k];
  out.vorschau = r.vorschau === true;
  const ru = r.ruhe && typeof r.ruhe === 'object' ? r.ruhe : {};
  out.ruhe = { an: typeof ru.an === 'boolean' ? ru.an : STANDARD.ruhe.an, von: zeit(ru.von, STANDARD.ruhe.von), bis: zeit(ru.bis, STANDARD.ruhe.bis) };
  out.trainingVorlauf = VORLAUF.includes(r.trainingVorlauf) ? r.trainingVorlauf : STANDARD.trainingVorlauf;
  out.essenZeit = zeit(r.essenZeit, STANDARD.essenZeit);
  const wz = Array.isArray(r.wasserZeiten) ? [...new Set(r.wasserZeiten.filter(t => ZEIT.test(t)))].sort().slice(0, 6) : null;
  out.wasserZeiten = wz?.length ? wz : [...STANDARD.wasserZeiten];
  out.fazitZeit = zeit(r.fazitZeit, STANDARD.fazitZeit);
  return out;
}

/** Liegt die Uhrzeit (Minuten seit Mitternacht) in der Ruhezeit? Die Ruhezeit darf über Mitternacht gehen (22:00–07:00). */
export function inRuhezeit(p, minute) {
  const r = p?.ruhe;
  if (!r?.an) return false;
  const von = minuten(zeit(r.von, '22:00')), bis = minuten(zeit(r.bis, '07:00'));
  if (von === bis) return false;
  return von < bis ? minute >= von && minute < bis : minute >= von || minute < bis;
}

/** Kurzbeschreibung für die Profil-Liste, z. B. „6 von 8 an · Ruhe 22:00–07:00“. */
export function zusammenfassung(p) {
  const n = KATEGORIEN.filter(([k]) => p[k]).length;
  return `${n} von ${KATEGORIEN.length} an${p.ruhe.an ? ` · Ruhe ${p.ruhe.von}–${p.ruhe.bis}` : ''}`;
}

/**
 * Lokale Mitteilungen (iOS) für die nächsten Tage – einmalige Einträge mit Datum, damit „heute schon erledigt“ zählt.
 * Beim nächsten Öffnen der App wird ohnehin neu geplant. Format wie bei der Nahrungsergänzung (Plugin StrivonErinnerungen):
 * { id, titel, text, stunde, minute, datum: 'JJJJ-MM-TT', ziel }.
 * @param {object} p Einstellungen (einstellungen())
 * @param {object} ctx { heute, minuteJetzt, trainings: [{datum, zeit:'HH:MM', titel, minuten}], gegessenHeute: bool,
 *   wasserHeuteErreicht: bool, trainiertHeute: bool, tage = 7, platz = 64 }
 * @returns {object[]} Einträge, nach Wichtigkeit (Training, Essen, Wochenfazit, Wasser), höchstens `platz`
 */
export function lokaleMitteilungen(p, ctx) {
  const { heute, minuteJetzt = 0, trainings = [], gegessenHeute = false, wasserHeuteErreicht = false, trainiertHeute = false } = ctx || {};
  const tage = Math.max(1, Math.min(14, ctx?.tage || 7)), platz = Math.max(0, ctx?.platz ?? 64);
  if (!heute) return [];
  const out = [];
  const nimm = (id, datum, t, titel, text, ziel) => {
    const m = minuten(t);
    if (datum === heute && m <= minuteJetzt) return; // schon vorbei
    if (inRuhezeit(p, m)) return;
    out.push({ id, titel, text, stunde: Math.floor(m / 60), minute: m % 60, datum, ziel });
  };
  // Training: Vorlauf vor der geplanten Uhrzeit (ohne Uhrzeit keine Erinnerung)
  if (p.training) {
    const bis = addDays(heute, tage - 1);
    for (const tr of trainings) {
      if (!tr?.datum || tr.datum < heute || tr.datum > bis || !ZEIT.test(tr.zeit || '')) continue;
      if (tr.datum === heute && trainiertHeute) continue;
      const start = minuten(tr.zeit), um = Math.max(0, start - p.trainingVorlauf);
      const titel = String(tr.titel || 'Training').slice(0, 60);
      nimm(`tr.${tr.datum}`, tr.datum, hhmm(um), p.trainingVorlauf ? `Gleich: ${titel}` : `Jetzt: ${titel}`,
        `Um ${tr.zeit} steht dein Training an${tr.minuten ? ` – ca. ${Math.round(tr.minuten)} min` : ''}.`, 'today');
    }
  }
  for (let i = 0; i < tage; i++) {
    const d = addDays(heute, i);
    if (p.essen && !(i === 0 && gegessenHeute)) {
      // Heute wissen wir es sicher; für die nächsten Tage plant die App beim Öffnen neu – bis dahin nur als Frage
      nimm(`es.${d}`, d, p.essenZeit, 'Essen eintragen?', i === 0 ? 'Heute ist noch nichts eingetragen. Ein Foto reicht schon.'
        : 'Magst du eintragen, was du heute gegessen hast? Ein Foto reicht schon.', 'nutrition');
    }
    if (p.wochenfazit && weekdayMon0(d) === 6) {
      nimm(`wf.${d}`, d, p.fazitZeit, 'Dein Wochenfazit', 'Wie lief deine Woche? Der Coach fasst sie dir in drei Sätzen zusammen.', 'wochenfazit');
    }
  }
  // Wasser: mehrmals am Tag – nur die nächsten drei Tage (iOS erlaubt höchstens 64 geplante Mitteilungen)
  if (p.wasser) {
    for (let i = 0; i < Math.min(3, tage); i++) {
      const d = addDays(heute, i);
      if (i === 0 && wasserHeuteErreicht) continue;
      for (const t of p.wasserZeiten) nimm(`wa.${d}.${t.replace(':', '')}`, d, t, 'Ein Glas Wasser?', 'Bis zu deinem Trinkziel fehlt noch etwas.', 'nutrition');
    }
  }
  const rang = e => ({ tr: 0, es: 1, wf: 2, wa: 3 }[e.id.slice(0, 2)] ?? 9);
  return out.sort((a, b) => rang(a) - rang(b) || a.datum.localeCompare(b.datum) || a.stunde - b.stunde || a.minute - b.minute).slice(0, platz);
}
