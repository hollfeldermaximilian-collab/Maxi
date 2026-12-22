// Mehrfachauswahl in der Einrichtung: mehrere Ziele, mehrere Trainingsorte, Unverträglichkeiten.
// Abwärtskompatibel: profile.goal / profile.location bleiben das Haupt-Ziel bzw. der Haupt-Ort (die erste Wahl);
// profile.goals / profile.locations ergänzen sie. Alte Profile ohne Listen funktionieren unverändert.

export const GOAL_IDS = ['fatloss', 'hypertrophy', 'strength', 'endurance', 'general', 'hybrid'];
export const GOAL_NAMES = { fatloss: 'Abnehmen', hypertrophy: 'Muskelaufbau', strength: 'Stärker werden', endurance: 'Ausdauer', general: 'Fit & gesund', hybrid: 'Kraft + Ausdauer' };
export const MAX_GOALS = 3;
export const LOCATION_IDS = ['gym', 'home', 'travel'];

const uniq = a => [...new Set(a)];
const validGoal = g => GOAL_IDS.includes(g);
const STRENGTHY = ['hypertrophy', 'strength'];

/** Ziele eines Profils in Reihenfolge (erstes = Hauptziel). Ein anders gesetztes profile.goal (z. B. vom Coach) gewinnt. */
export function goalsOf(p = {}) {
  const list = Array.isArray(p?.goals) ? uniq(p.goals.filter(validGoal)) : [];
  const main = validGoal(p?.goal) ? p.goal : null;
  if (!list.length) return main ? [main] : [];
  if (!main) return list;
  if (!list.includes(main)) return [main];
  return uniq([main, ...list]);
}

/** Orte eines Profils in Reihenfolge (erster = Haupt-Ort, für ihn wird der Plan gebaut). */
export function locationsOf(p = {}) {
  const list = Array.isArray(p?.locations) ? uniq(p.locations.filter(l => LOCATION_IDS.includes(l))) : [];
  const main = LOCATION_IDS.includes(p?.location) ? p.location : null;
  if (!list.length) return main ? [main] : [];
  if (!main) return list;
  if (!list.includes(main)) return [main];
  return uniq([main, ...list]);
}

/** Eintrag umschalten, Reihenfolge der Auswahl bleibt erhalten; höchstens max Einträge. → { list, full } */
export function toggleOrdered(list, v, max = Infinity) {
  const a = (list || []).slice();
  const i = a.indexOf(v);
  if (i >= 0) { a.splice(i, 1); return { list: a, full: false }; }
  if (a.length >= max) return { list: a, full: true };
  a.push(v);
  return { list: a, full: false };
}

/**
 * Welche Ausrichtung der Plan-Generator bekommt.
 * Abnehmen + Muskelaufbau/Kraft → Kraftplan (Muskeln aufbauen bzw. halten), das Defizit kommt über die Ernährung.
 * Muskelaufbau/Kraft + Ausdauer → Hybrid. „Fit & gesund“ tritt hinter konkretere Ziele zurück.
 */
export function planGoal(goals) {
  const g = uniq((goals || []).filter(validGoal));
  if (!g.length) return 'general';
  const set = new Set(g);
  const strengthy = g.find(x => STRENGTHY.includes(x));
  if (set.has('fatloss') && strengthy) return strengthy;
  if (strengthy && (set.has('endurance') || set.has('hybrid'))) return 'hybrid';
  return g.find(x => x !== 'general') || 'general';
}

/** Profil für den Plan-Generator: goal = abgeleitete Ausrichtung (das gespeicherte Profil bleibt unverändert). */
export function planProfile(p = {}) {
  const goals = goalsOf(p);
  if (goals.length <= 1) return p;
  return { ...p, goal: planGoal(goals), goals };
}

/** Vorauswahl für die Ernährungsziele: Abnehmen → Defizit (moderat, wenn zugleich Muskelaufbau/Kraft), Muskelaufbau → Überschuss. */
export function nutriGoalFor(p = {}) {
  const g = goalsOf(p);
  if (g.includes('fatloss')) return { goal: 'lose', moderate: g.some(x => STRENGTHY.includes(x)) };
  if (g[0] === 'hypertrophy' || (g.includes('hypertrophy') && !g.includes('endurance'))) return { goal: 'gain', moderate: false };
  return { goal: 'maintain', moderate: false };
}

/** „Abnehmen + Muskelaufbau“ */
export function goalLabel(p = {}) {
  return goalsOf(p).map(g => GOAL_NAMES[g]).join(' + ');
}

/** Kurze Erklärung, wie mehrere Ziele kombiniert werden (leer bei einem Ziel). */
export function comboNote(goals) {
  const g = uniq((goals || []).filter(validGoal));
  if (g.length < 2) return '';
  const pg = planGoal(g);
  if (g.includes('fatloss') && STRENGTHY.includes(pg)) return `Kraftplan für ${pg === 'strength' ? 'Kraft' : 'Muskelaufbau'}; abnehmen klappt dazu über ein moderates Kaloriendefizit (ca. 10 %) – einstellbar im Essen-Reiter unter Ziele.`;
  if (pg === 'hybrid') return 'Kraft- und Ausdauertage im Wechsel, damit sich beides nicht ausbremst.';
  return `Schwerpunkt ist dein Hauptziel „${GOAL_NAMES[g[0]]}“, die weiteren Ziele fließen in Coach und Tipps ein.`;
}

/** Sportarten, die zu den Zielen passen (Vorauswahl, solange niemand selbst gewählt hat). */
export const SPORTS_FOR_GOAL = { fatloss: ['strength', 'run'], hybrid: ['strength', 'run'], endurance: ['run'], general: ['strength', 'mobility'] };
export function sportsForGoals(goals) {
  const out = [];
  for (const g of goals || []) for (const s of SPORTS_FOR_GOAL[g] || ['strength']) if (!out.includes(s)) out.push(s);
  return out.length ? out : ['strength'];
}

// ---------- Unverträglichkeiten: Schnellwahl → Stichwörter für den Namensabgleich (keine Garantie) ----------
export const ALLERGENS = {
  laktose: { label: 'Laktose', words: ['Milch', 'Käse', 'Joghurt', 'Quark', 'Sahne'] },
  gluten: { label: 'Gluten', words: ['Weizen', 'Dinkel', 'Roggen', 'Gerste', 'Brot', 'Nudel'] },
  erdnuss: { label: 'Erdnüsse', words: ['Erdnuss'] },
  nuesse: { label: 'Nüsse', words: ['Nuss', 'Mandel', 'Cashew', 'Pistazie'] },
  ei: { label: 'Ei', words: ['Eier', 'Rührei', 'Spiegelei', 'Omelett', 'Mayonnaise'] },
  soja: { label: 'Soja', words: ['Soja', 'Tofu'] },
  fisch: { label: 'Fisch', words: ['Fisch', 'Lachs', 'Thunfisch', 'Forelle', 'Hering', 'Kabeljau'] },
  meeresfruechte: { label: 'Meeresfrüchte', words: ['Garnele', 'Shrimp', 'Muschel', 'Krabbe'] },
  sesam: { label: 'Sesam', words: ['Sesam', 'Tahin'] },
  sellerie: { label: 'Sellerie', words: ['Sellerie'] },
  senf: { label: 'Senf', words: ['Senf'] }
};

const terms = text => String(text || '').split(/[,;\n]/).map(x => x.trim()).filter(x => x.length >= 2);

/** Gespeicherten Text in Schnellwahl + eigene Stichwörter zerlegen (eigene = alles, was keine Schnellwahl abdeckt). */
export function splitAllergies(text, tags = []) {
  const valid = (tags || []).filter(t => ALLERGENS[t]);
  const covered = new Set(valid.flatMap(t => ALLERGENS[t].words.map(w => w.toLowerCase())));
  const custom = uniq(terms(text).filter(w => !covered.has(w.toLowerCase())));
  return { tags: valid, custom };
}

/** Schnellwahl + eigene Stichwörter → Text für nutritionPrefs.allergies (kommagetrennt, ohne Doppelte). */
export function allergiesText(tags = [], custom = []) {
  const words = [...(tags || []).filter(t => ALLERGENS[t]).flatMap(t => ALLERGENS[t].words), ...terms(Array.isArray(custom) ? custom.join(',') : custom)];
  const seen = new Set(), out = [];
  for (const w of words) { const k = w.toLowerCase(); if (!seen.has(k)) { seen.add(k); out.push(w); } }
  return out.join(', ').slice(0, 300);
}
