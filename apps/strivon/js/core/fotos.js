// Fotos für Kopfbereiche (Monolith-Design): 13 dunkle Fitness-Fotos, lokal in assets/photos
// (Unsplash-Lizenz; nicht live laden – keine Nutzer-IPs an Dritte, offline verfügbar).
// Pro Kalendertag einmal gewählt und gespeichert: Den ganzen Tag bleibt es gleich, jede Stelle (Heute, Training …)
// bekommt ein anderes Foto, und am neuen Tag kommt keines der Fotos vom Vortag wieder – nie zweimal hintereinander.
// Die Anmeldung zeigt immer Foto 1.

const DIR = 'assets/photos/';
export const FOTOS = [
  'Kreuzheben im Dunkeln', 'Frau im Profil', 'Langhantel im Nacken', 'Am Kabelzug', 'Klimmzug', 'Mit Kopfhörern im Studio',
  'Seitstütz', 'Seilklettern', 'Satzpause auf der Bank', 'Langhantel, blau-grau', 'Kreide an der Langhantel',
  'Klimmzug von hinten', 'Battle Ropes'
].map((alt, i) => ({ src: `${DIR}foto-${String(i + 1).padStart(2, '0')}.webp`, alt }));

/** Stellen, die am selben Tag je ein eigenes Foto bekommen (Reihenfolge = Vergabe). */
export const STELLEN = ['today', 'training', 'nutrition', 'history', 'community', 'profile'];
export const LOGIN_FOTO = FOTOS[0];
const KEY = 'strivon.fotos';

/** Rein: Auswahl für einen Tag. vorher = Foto-Indizes des letzten Tages (werden ausgelassen), zufall() ∈ [0,1). */
export function waehle(vorher = [], zufall = Math.random) {
  const raus = new Set(vorher);
  let pool = FOTOS.map((_, i) => i).filter(i => !raus.has(i));
  if (pool.length < STELLEN.length) pool = FOTOS.map((_, i) => i); // nur theoretisch: zu wenige Fotos übrig
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(zufall() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  return pool.slice(0, STELLEN.length);
}

const heute = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

/** Auswahl des Tages (gespeichert je Gerät); speicher = localStorage-artig (für Tests austauschbar). */
export function tagesAuswahl(datum = heute(), speicher = globalThis.localStorage) {
  let alt = null;
  try { alt = JSON.parse(speicher?.getItem(KEY) || 'null'); } catch { alt = null; }
  const gueltig = a => Array.isArray(a?.ids) && a.ids.length === STELLEN.length && a.ids.every(i => Number.isInteger(i) && i >= 0 && i < FOTOS.length);
  if (alt?.datum === datum && gueltig(alt)) return alt.ids;
  // Neuer Tag: die Fotos des zuletzt gespeicherten Tages auslassen
  const ids = waehle(gueltig(alt) ? alt.ids : []);
  try { speicher?.setItem(KEY, JSON.stringify({ datum, ids })); } catch { /* privater Modus: dann eben ohne Speichern */ }
  return ids;
}

/** Foto für eine Stelle heute → {src, alt}. Unbekannte Stelle → erstes Foto des Tages. */
export function fotoFuer(stelle, datum, speicher) {
  const ids = tagesAuswahl(datum, speicher);
  return FOTOS[ids[Math.max(0, STELLEN.indexOf(stelle))]];
}
