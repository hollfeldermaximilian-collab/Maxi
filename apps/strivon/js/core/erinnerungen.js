// Nahrungsergänzung: geplante Einnahmen je Tag (Kalender), Kalenderdatei (ICS) und Erinnerungen als lokale
// Mitteilungen in der iOS-App (Plugin StrivonErinnerungen, Erinnerungen.swift). Im Web schickt weiter der Server
// die Push-Nachrichten (strivon_api/push.py) – dort entscheidet er selbst, ob der Eintrag schon abgehakt ist.
// planeJetzt() plant auf dem iPhone zusätzlich Training, Essen, Wasser und Wochenfazit (core/mitteilungen.js) –
// je nach den Mitteilungs-Einstellungen (meta/mitteilungen) und ohne Ruhezeit.
// Die Berechnungen sind rein (in Node testbar); nur startErinnerungen()/planeJetzt() laden Store und App-Hülle.
import { addDays, weekdayMon0 } from './util.js';

export const PLUGIN = 'StrivonErinnerungen';
/** iOS plant höchstens 64 lokale Mitteilungen je App. */
export const MAX_MITTEILUNGEN = 64;
const ALLE_TAGE = [0, 1, 2, 3, 4, 5, 6];
const WD = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const ICS_TAG = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];
const ZEIT = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** Wochentage einer Erinnerung (0 = Montag … 6 = Sonntag); leer = täglich. */
const tageVon = r => [...new Set((r?.days?.length ? r.days : ALLE_TAGE).filter(d => Number.isInteger(d) && d >= 0 && d <= 6))].sort();
/** Gültige, sortierte Uhrzeiten einer Erinnerung. */
const zeitenVon = r => [...new Set((r?.times || []).filter(t => ZEIT.test(t)))].sort();
/** Hat dieser Eintrag eine eingeschaltete Erinnerung mit Uhrzeit? */
export const hatErinnerung = s => !!(s?.remind?.on && zeitenVon(s.remind).length);

/** Kurzbeschreibung einer Erinnerung, z. B. „08:00 · Mo–Fr“ oder „08:00, 20:00 · 3× pro Woche“. */
export function remindLabel(r) {
  if (!r?.on || !zeitenVon(r).length) return '';
  const days = tageVon(r);
  const d = days.length === 7 ? 'täglich' : days.join() === '0,1,2,3,4' ? 'Mo–Fr' : days.join() === '5,6' ? 'Sa + So' : days.length <= 3 ? days.map(i => WD[i]).join(', ') : `${days.length}× pro Woche`;
  return `${zeitenVon(r).join(', ')} · ${d}`;
}
/** Text der Erinnerung – derselbe Satz, den der Server als Push schickt (strivon_api/push.py → supp_message). */
export function remindText(s) { return `Hast du heute schon ${s.name}${s.dose ? ` (${s.dose})` : ''} genommen?`; }

/** Einnahmen an einem Tag für den Kalender: geplante (Erinnerung an diesem Wochentag) mit Uhrzeiten, dazu alles,
 *  was an dem Tag abgehakt wurde. genommen = IDs aus metrics[datum].supps. */
export function einnahmenAm(supps, datum, genommen = []) {
  const wd = weekdayMon0(datum), ab = new Set(genommen || []);
  const out = [];
  for (const s of supps || []) {
    if (!s?.id || !s.name) continue;
    const geplant = hatErinnerung(s) && tageVon(s.remind).includes(wd);
    if (!geplant && !ab.has(s.id)) continue;
    out.push({ id: s.id, name: s.name, dose: s.dose || '', zeiten: geplant ? zeitenVon(s.remind) : [], geplant, genommen: ab.has(s.id) });
  }
  return out.sort((a, b) => (a.zeiten[0] || '99:99').localeCompare(b.zeiten[0] || '99:99') || a.name.localeCompare(b.name, 'de'));
}

/** Lokale Mitteilungen (iOS) aus den Einträgen berechnen. Ist ein Eintrag heute schon abgehakt, kommt die heutige
 *  Erinnerung nicht: Der Wochentag läuft dann diese Woche als einmalige Mitteilung in 7 Tagen weiter (beim nächsten
 *  Öffnen der App wird ohnehin neu geplant). Ein Eintrag = eine Uhrzeit; wochentage nach Apple (1 = Sonntag … 7 = Samstag),
 *  leer = täglich; datum = einmalig an diesem Tag.
 *  @returns {{eintraege: object[], anzahl: number, gekuerzt: boolean}} anzahl = Mitteilungen, die iOS dafür anlegt */
export function mitteilungenPlanen(supps, { heute, minuteJetzt = 0, genommenHeute = [] }) {
  const wdHeute = weekdayMon0(heute), ab = new Set(genommenHeute || []);
  const apple = d => (d + 1) % 7 + 1; // Mo(0) → 2 … Sa(5) → 7, So(6) → 1
  const eintraege = [];
  let anzahl = 0, gekuerzt = false;
  const nimm = (e, n) => { if (anzahl + n > MAX_MITTEILUNGEN) { gekuerzt = true; return; } eintraege.push(e); anzahl += n; };
  for (const s of supps || []) {
    if (!s?.id || !hatErinnerung(s)) continue;
    const tage = tageVon(s.remind);
    const basis = { titel: `Erinnerung: ${s.name}`, text: remindText(s), ziel: 'nutrition' };
    for (const zeit of zeitenVon(s.remind)) {
      const [, hh, mm] = zeit.match(ZEIT);
      const stunde = Number(hh), minute = Number(mm), id = `${s.id}.${hh}${mm}`;
      const heuteNochOffen = tage.includes(wdHeute) && stunde * 60 + minute > minuteJetzt;
      if (!(heuteNochOffen && ab.has(s.id))) {
        nimm({ ...basis, id, stunde, minute, wochentage: tage.length === 7 ? [] : tage.map(apple) }, tage.length === 7 ? 1 : tage.length);
        continue;
      }
      // heute schon genommen: heute auslassen, alle anderen Tage wie gewohnt
      const andere = tage.filter(d => d !== wdHeute);
      if (andere.length) nimm({ ...basis, id, stunde, minute, wochentage: andere.map(apple) }, andere.length);
      nimm({ ...basis, id: `${id}.n`, stunde, minute, datum: addDays(heute, 7) }, 1);
    }
  }
  return { eintraege, anzahl, gekuerzt };
}

/** VEVENTs für die Kalenderdatei: je Eintrag und Uhrzeit ein wiederkehrender Termin (5 min) mit Erinnerung zur Uhrzeit.
 *  Ortszeit ohne Zeitzone („floating“), damit der Termin auch nach Reisen um 8 Uhr bleibt. */
export function icsEinnahmen(supps, { heute, stamp }) {
  const txt = v => String(v).replace(/[\\;,]/g, m => '\\' + m).replace(/\n/g, '\\n');
  const out = [];
  for (const s of supps || []) {
    if (!s?.id || !hatErinnerung(s)) continue;
    const tage = tageVon(s.remind);
    let start = heute; // erster Tag ab heute, der zu den Wochentagen passt
    for (let i = 0; i < 7 && !tage.includes(weekdayMon0(start)); i++) start = addDays(start, 1);
    for (const zeit of zeitenVon(s.remind)) {
      const hhmm = zeit.replace(':', ''), ds = start.replace(/-/g, '');
      const was = `${s.name}${s.dose ? ` (${s.dose})` : ''}`;
      out.push('BEGIN:VEVENT', `UID:strivon-supp-${String(s.id).replace(/[^A-Za-z0-9_-]/g, '')}-${hhmm}@strivon.local`, `DTSTAMP:${stamp}`,
        `DTSTART:${ds}T${hhmm}00`, 'DURATION:PT5M',
        tage.length === 7 ? 'RRULE:FREQ=DAILY' : `RRULE:FREQ=WEEKLY;BYDAY=${tage.map(d => ICS_TAG[d]).join(',')}`,
        `SUMMARY:${txt(`${was} nehmen`)}`, 'CATEGORIES:STRIVON,Nahrungsergänzung',
        'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${txt(remindText(s))}`, 'TRIGGER:PT0M', 'END:VALARM', 'END:VEVENT');
    }
  }
  return out.map(falte);
}

/** RFC 5545: Zeilen höchstens 75 Byte; längere werden umbrochen, die Fortsetzung beginnt mit einem Leerzeichen.
 *  Umbrochen wird nur zwischen ganzen Zeichen (UTF-8, z. B. „ä“ = 2 Byte). */
function falte(zeile) {
  const enc = new TextEncoder();
  if (enc.encode(zeile).length <= 75) return zeile;
  const teile = []; let cur = '', len = 0, max = 75;
  for (const ch of zeile) {
    const n = enc.encode(ch).length;
    if (len + n > max) { teile.push(cur); cur = ''; len = 0; max = 74; }
    cur += ch; len += n;
  }
  teile.push(cur);
  return teile.join('\r\n ');
}

// ------------------------------------------------------------------ iOS-App: planen (nur dort, sonst tut nichts)
let gestartet = false, letzterPlan = '', kette = Promise.resolve();

/** Plant die Mitteilungen dieses iPhones neu (ersetzt alle eigenen). Fragt NICHT nach der Erlaubnis.
 *  @returns {Promise<{geplant:number, gekuerzt:boolean, erlaubnis:string}|null>} null außerhalb der App */
export function planeJetzt({ erzwingen = false } = {}) {
  kette = kette.then(async () => {
    const N = await import('../native.js');
    if (!N.isNative() || !(await N.hasPlugin(PLUGIN))) return null;
    const { store } = await import('../store.js');
    const { localDate } = await import('./util.js');
    const M = await import('./mitteilungen.js');
    const jetzt = new Date(), heute = localDate(jetzt), minuteJetzt = jetzt.getHours() * 60 + jetzt.getMinutes();
    const ein = M.einstellungen(store.meta('mitteilungen', null));
    const plan = ein.supps ? mitteilungenPlanen(store.meta('supplements', []) || [], {
      heute, minuteJetzt, genommenHeute: store.get('metrics', heute)?.supps || []
    }) : { eintraege: [], anzahl: 0, gekuerzt: false };
    // Training, Essen, Wasser, Wochenfazit: einmalige Einträge für die nächsten 7 Tage (Platz nach der Nahrungsergänzung)
    const weitere = M.lokaleMitteilungen(ein, { heute, minuteJetzt, ...(await tagesstand(store, heute)), platz: MAX_MITTEILUNGEN - plan.anzahl });
    // Fasten-Timer (core/fasten.js): „geschafft“ bzw. „Essfenster schließt bald“ – höchstens ein Eintrag
    const F = await import('./fasten.js');
    const fasten = plan.anzahl + weitere.length < MAX_MITTEILUNGEN ? F.fastenMitteilungen(store.meta('fasten', null), jetzt.getTime()) : [];
    // Schritte (core/schritte.js): abends, wenn das Tagesziel beim letzten Abgleich noch weit weg war – höchstens ein Eintrag
    const S = await import('./schritte.js'), A = await import('../app.js');
    const schritt = plan.anzahl + weitere.length + fasten.length < MAX_MITTEILUNGEN ? S.schritteMitteilung(S.erinnerungEinstellung(A.prefs().stepReminder), {
      heute, minuteJetzt, schritteHeute: store.get('metrics', heute)?.steps ?? null, ziel: S.schrittZiel(A.prefs().stepGoal), inRuhezeit: m => M.inRuhezeit(ein, m)
    }) : null;
    const eintraege = [...plan.eintraege, ...weitere, ...fasten, ...(schritt ? [schritt] : [])];
    const schluessel = JSON.stringify(eintraege);
    if (!erzwingen && schluessel === letzterPlan) return null;
    const r = await N.nativeCall(PLUGIN, 'planen', { eintraege });
    if (r?.erlaubnis === 'granted') letzterPlan = schluessel; // ohne Erlaubnis beim nächsten Mal erneut versuchen
    return { geplant: r?.geplant ?? 0, gekuerzt: !!(r?.gekuerzt || plan.gekuerzt), erlaubnis: r?.erlaubnis || 'prompt' };
  }).catch(() => null);
  return kette;
}

/** Was die lokalen Erinnerungen wissen müssen: geplante Trainings der nächsten 7 Tage, heute schon gegessen/getrunken/trainiert. */
async function tagesstand(store, heute) {
  const out = { trainings: [], gegessenHeute: false, wasserHeuteErreicht: false, trainiertHeute: false };
  try {
    const A = await import('../app.js');
    for (let i = 0; i < 7; i++) {
      const d = addDays(heute, i), r = A.plannedFor(d);
      if (r?.day && !r.skipped && r.time) out.trainings.push({ datum: d, zeit: String(r.time).padStart(5, '0'), titel: r.day.title, minuten: r.day.est_min });
    }
  } catch { /* ohne Plan keine Trainings-Erinnerung */ }
  out.gegessenHeute = store.all('foodlog').some(e => e?.date === heute);
  out.trainiertHeute = store.all('sessions').some(s => s?.date === heute && s.status !== 'active');
  const ziel = (store.meta('nutritionGoals', {}) || {}).water_ml || 2000;
  out.wasserHeuteErreicht = ((store.get('metrics', heute) || {}).water_ml || 0) >= ziel;
  return out;
}

/** Stand auf diesem iPhone: {erlaubnis: 'granted'|'denied'|'prompt', geplant} oder null (Web/alte App-Version). */
export async function erinnerungStand() {
  const N = await import('../native.js');
  if (!N.isNative() || !(await N.hasPlugin(PLUGIN))) return null;
  try { return await N.nativeCall(PLUGIN, 'stand'); } catch { return null; }
}
/** Erlaubnis für Mitteilungen erfragen (nur aus einem Tipp heraus) und danach sofort planen. */
export async function erinnerungErlauben() {
  const N = await import('../native.js');
  const r = await N.nativeCall(PLUGIN, 'erlauben');
  const p = await planeJetzt({ erzwingen: true });
  return { erlaubnis: r?.erlaubnis || 'prompt', ...(p || {}) };
}

/** Einmal je App-Start: bei Änderungen an Einträgen/Abhaken und bei Rückkehr in die App neu planen;
 *  Tipp auf eine Erinnerung öffnet den Essen-Reiter. Im Web und in Claude passiert nichts. */
export async function startErinnerungen() {
  if (gestartet || typeof window === 'undefined') return;
  gestartet = true;
  const N = await import('../native.js');
  if (!N.isNative() || !(await N.hasPlugin(PLUGIN))) return;
  const { store } = await import('../store.js');
  let t = 0;
  const bald = () => { clearTimeout(t); t = setTimeout(() => planeJetzt(), 500); };
  store.on(c => { if (['meta', 'metrics', 'foodlog', 'sessions', '*'].includes(c)) bald(); }); // z. B. gegessen → heutige Essen-Erinnerung fällt weg
  document.addEventListener('strivon:resume', bald);
  N.onNative(PLUGIN, 'geoeffnet', d => { const ziel = String(d?.ziel || 'nutrition').replace(/[^a-z0-9/-]/gi, ''); location.hash = ziel || 'nutrition'; });
  bald();
}
// Startet sich beim ersten Import selbst (Startseite und Essen laden dieses Modul) – idempotent.
if (typeof window !== 'undefined' && typeof document !== 'undefined') queueMicrotask(() => { startErinnerungen().catch(() => {}); });
