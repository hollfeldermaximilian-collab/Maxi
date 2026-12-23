// Intervallfasten (Fasten-Timer im Essen-Reiter): Pläne, laufendes Fasten, Verlauf und lokale Erinnerungen.
// Rein und in Node testbar; der Zustand liegt in meta/fasten (synchronisiert wie andere Einstellungen):
// { plan: '16:8', stunden: 16, aktiv: { start: ISO } | null, verlauf: [{ start, ende, ziel_h }], erinnerung: true }
// Die Hinweise beschreiben, was viele erleben – keine medizinischen Versprechen, keine Diagnose.

export const FASTEN_PLAENE = [
  { k: '14:10', stunden: 14, info: 'Sanfter Einstieg' },
  { k: '16:8', stunden: 16, info: 'Am häufigsten' },
  { k: '18:6', stunden: 18, info: 'Fortgeschritten' },
  { k: '20:4', stunden: 20, info: 'Sehr kurzes Essfenster' }
];
export const MIN_STUNDEN = 10, MAX_STUNDEN = 23;
export const VERLAUF_MAX = 30;
export const HINWEIS_GESUNDHEIT = 'Schwanger, stillend, mit Diabetes, Essstörung (auch früher), Untergewicht oder regelmäßigen Medikamenten? Dann Fasten bitte vorher ärztlich abklären.';

/** Phasen-Hinweise nach Stunden – beschreibend, ohne Wirkversprechen. */
export const PHASEN = [
  { ab: 0, titel: 'Gerade gestartet', text: 'Die letzte Mahlzeit wird noch verdaut. Wasser, ungesüßter Tee und schwarzer Kaffee sind erlaubt.' },
  { ab: 4, titel: 'Ruhige Phase', text: 'Für die meisten fühlt sich das noch wie ein normaler Abstand zwischen zwei Mahlzeiten an.' },
  { ab: 10, titel: 'Hunger in Wellen', text: 'Hunger kommt oft in Wellen und geht wieder vorbei. Ein Glas Wasser hilft vielen.' },
  { ab: 14, titel: 'Endspurt', text: 'Du bist weit gekommen. Wenn dir schwindlig oder unwohl wird: lieber abbrechen und etwas essen.' },
  { ab: 16, titel: 'Länger als 16 Stunden', text: 'Achte auf genug Flüssigkeit und plane die erste Mahlzeit ausgewogen.' }
];

const H = 3600e3;
const klemm = h => Math.max(MIN_STUNDEN, Math.min(MAX_STUNDEN, Math.round(Number(h) || 16)));

/** Standard-Zustand, ergänzt um fehlende Felder. */
export function fastenZustand(f) {
  const s = f && typeof f === 'object' ? f : {};
  const stunden = klemm(s.stunden ?? FASTEN_PLAENE.find(p => p.k === s.plan)?.stunden ?? 16);
  const aktiv = s.aktiv?.start && !Number.isNaN(Date.parse(s.aktiv.start)) ? { start: s.aktiv.start } : null;
  const verlauf = Array.isArray(s.verlauf) ? s.verlauf.filter(v => v && v.start && v.ende).slice(0, VERLAUF_MAX) : [];
  return { plan: FASTEN_PLAENE.find(p => p.stunden === stunden)?.k || 'eigen', stunden, aktiv, verlauf, erinnerung: s.erinnerung !== false };
}

/** Plan wählen (Schlüssel wie „16:8“ oder eigene Stundenzahl). */
export function planSetzen(f, planOderStunden) {
  const z = fastenZustand(f);
  const p = FASTEN_PLAENE.find(x => x.k === planOderStunden);
  return fastenZustand({ ...z, stunden: p ? p.stunden : klemm(planOderStunden) });
}

/** Fasten starten (Start darf in der Vergangenheit liegen, nie in der Zukunft). */
export function fastenStarten(f, jetzt = Date.now(), start = null) {
  const z = fastenZustand(f);
  const t = Math.min(jetzt, start == null ? jetzt : Date.parse(start) || jetzt);
  return { ...z, aktiv: { start: new Date(t).toISOString() } };
}

/** Startzeit eines laufenden Fastens ändern (höchstens 48 h zurück, nicht in die Zukunft). */
export function startAendern(f, start, jetzt = Date.now()) {
  const z = fastenZustand(f);
  if (!z.aktiv) return z;
  const t = Date.parse(start);
  if (Number.isNaN(t)) return z;
  return { ...z, aktiv: { start: new Date(Math.max(jetzt - 48 * H, Math.min(jetzt, t))).toISOString() } };
}

/** Fasten beenden: kommt in den Verlauf (neueste zuerst). Unter 1 h zählt es nicht (versehentlich gestartet). */
export function fastenBeenden(f, jetzt = Date.now()) {
  const z = fastenZustand(f);
  if (!z.aktiv) return z;
  const start = Date.parse(z.aktiv.start);
  const eintrag = { start: z.aktiv.start, ende: new Date(jetzt).toISOString(), ziel_h: z.stunden };
  const verlauf = jetzt - start >= H ? [eintrag, ...z.verlauf].slice(0, VERLAUF_MAX) : z.verlauf;
  return { ...z, aktiv: null, verlauf };
}

/** Stand für die Anzeige: Fortschritt, Rest, Ziel-Ende, Phase; ohne laufendes Fasten das Essfenster seit dem letzten. */
export function fastenStand(f, jetzt = Date.now()) {
  const z = fastenZustand(f);
  if (!z.aktiv) {
    const letzt = z.verlauf[0];
    const fensterEnde = letzt ? Date.parse(letzt.ende) + (24 - (letzt.ziel_h || z.stunden)) * H : null;
    return { aktiv: false, stunden: z.stunden, essfensterBis: fensterEnde && fensterEnde > jetzt ? fensterEnde : null, letzt: letzt || null };
  }
  const start = Date.parse(z.aktiv.start), ziel = start + z.stunden * H, vergangen = Math.max(0, jetzt - start);
  const h = vergangen / H;
  const phase = [...PHASEN].reverse().find(p => h >= p.ab) || PHASEN[0];
  return { aktiv: true, stunden: z.stunden, start, ziel, vergangen, rest: Math.max(0, ziel - jetzt), frac: Math.min(1, vergangen / (z.stunden * H)), geschafft: jetzt >= ziel, phase };
}

/** Kennzahlen des Verlaufs: geschaffte Fasten, Schnitt in Stunden, Serie (Tage in Folge mit geschafftem Ziel). */
export function fastenStatistik(f) {
  const z = fastenZustand(f);
  const dauer = v => (Date.parse(v.ende) - Date.parse(v.start)) / H;
  const geschafft = z.verlauf.filter(v => dauer(v) >= (v.ziel_h || z.stunden) - 1e-9);
  const schnitt = z.verlauf.length ? z.verlauf.reduce((s, v) => s + dauer(v), 0) / z.verlauf.length : 0;
  const tag = t => { const d = new Date(t); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; };
  const tage = new Set(geschafft.map(v => tag(Date.parse(v.ende))));
  let serie = 0;
  for (let d = z.verlauf[0] ? Date.parse(z.verlauf[0].ende) : 0; d && tage.has(tag(d)); d -= 24 * H) serie++;
  return { anzahl: z.verlauf.length, geschafft: geschafft.length, schnitt: Math.round(schnitt * 10) / 10, serie };
}

/** „15:42“ bzw. „1:05“ aus Millisekunden (Stunden:Minuten, aufgerundet auf die Minute). */
export function hm(ms) {
  const m = Math.max(0, Math.ceil(ms / 60e3));
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
}

/** Lokale Mitteilungen (gleiches Format wie core/erinnerungen.js): Fasten geschafft / Essfenster schließt bald. */
export function fastenMitteilungen(f, jetzt = Date.now()) {
  const z = fastenZustand(f);
  if (!z.erinnerung) return [];
  const st = fastenStand(z, jetzt);
  const bei = (t, e) => { const d = new Date(t); return { ...e, ziel: 'nutrition', datum: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, stunde: d.getHours(), minute: d.getMinutes() }; };
  if (st.aktiv && !st.geschafft) return [bei(st.ziel, { id: 'fasten.ziel', titel: 'Fasten geschafft', text: `Deine ${z.stunden} Stunden sind um – dein Essfenster ist offen.` })];
  if (!st.aktiv && st.essfensterBis && st.essfensterBis - 30 * 60e3 > jetzt) return [bei(st.essfensterBis - 30 * 60e3, { id: 'fasten.fenster', titel: 'Essfenster schließt bald', text: 'In 30 Minuten beginnt dein nächstes Fasten.' })];
  return [];
}
