// Einkaufsliste (Essen › Einkauf): Einträge aus Rezepten, dem Wochen-Essensplan und von Hand, nach Gängen im
// Laden sortiert, gleiche Dinge zusammengefasst. Rein und in Node testbar; gespeichert in meta/einkauf.
// Eintrag: { id, name, menge: number|null, einheit: 'g'|'ml'|'Stk'|…|'', gang, erledigt, quelle?: string[] }
import { normalize } from './nutrition.js';

export const GAENGE = [
  { k: 'obst', name: 'Obst & Gemüse', w: ['apfel', 'banane', 'beere', 'erdbeer', 'heidelbeer', 'himbeer', 'orange', 'zitrone', 'limette', 'mango', 'ananas', 'kiwi', 'traube', 'birne', 'pfirsich', 'tomate', 'gurke', 'paprika', 'salat', 'spinat', 'brokkoli', 'karotte', 'mohre', 'zwiebel', 'knoblauch', 'kartoffel', 'zucchini', 'avocado', 'pilz', 'champignon', 'lauch', 'kohl', 'blumenkohl', 'rucola', 'ingwer', 'kraeuter', 'petersilie', 'basilikum', 'suesskartoffel', 'mais', 'erbse', 'obst', 'gemuese'] },
  { k: 'brot', name: 'Brot & Backwaren', w: ['brot', 'brotchen', 'broetchen', 'toast', 'wrap', 'tortilla', 'baguette', 'croissant', 'bagel', 'knackebrot'] },
  { k: 'kuehl', name: 'Kühlregal', w: ['milch', 'joghurt', 'quark', 'skyr', 'kase', 'kaese', 'mozzarella', 'feta', 'butter', 'sahne', 'schmand', 'frischkase', 'frischkaese', 'hutten', 'huettenkaese', 'ei', 'eier', 'tofu', 'hummus', 'kefir', 'buttermilch', 'pudding'] },
  { k: 'fleisch', name: 'Fleisch & Fisch', w: ['hahnchen', 'haehnchen', 'huhn', 'pute', 'rind', 'schwein', 'hack', 'steak', 'schinken', 'salami', 'wurst', 'lachs', 'thunfisch', 'fisch', 'garnele', 'shrimp', 'forelle', 'kabeljau', 'speck'] },
  { k: 'vorrat', name: 'Vorrat & Trockenware', w: ['reis', 'nudel', 'pasta', 'spaghetti', 'haferflocken', 'hafer', 'musli', 'muesli', 'mehl', 'zucker', 'ol', 'oel', 'olivenol', 'essig', 'linse', 'bohne', 'kichererbse', 'quinoa', 'couscous', 'bulgur', 'nuss', 'mandel', 'erdnuss', 'samen', 'chia', 'leinsamen', 'honig', 'marmelade', 'senf', 'ketchup', 'sosse', 'sauce', 'gewurz', 'gewuerz', 'salz', 'pfeffer', 'bruehe', 'dose', 'passiert', 'proteinpulver', 'whey', 'reiswaffel'] },
  { k: 'tk', name: 'Tiefkühl', w: ['tk', 'tiefkuhl', 'tiefkuehl', 'gefror', 'eis', 'pizza'] },
  { k: 'getraenke', name: 'Getränke', w: ['wasser', 'saft', 'cola', 'limo', 'tee', 'kaffee', 'bier', 'wein', 'schorle', 'energy', 'drink'] },
  { k: 'suess', name: 'Süßes & Snacks', w: ['schoko', 'schokolade', 'chips', 'keks', 'riegel', 'gummi', 'bonbon', 'snack', 'popcorn', 'kuchen'] },
  { k: 'sonst', name: 'Sonstiges', w: [] }
];
const GANG_ORDNUNG = Object.fromEntries(GAENGE.map((g, i) => [g.k, i]));

/** Gang im Laden für einen Namen (Wortanfang zählt: „Haferflocken zart“ → Vorrat). */
export function gangVon(name) {
  const ws = normalize(name).split(' ');
  // TK zuerst („TK-Beeren“ gehört in die Tiefkühltruhe, nicht zum Obst)
  for (const k of ['tk', ...GAENGE.map(g => g.k).filter(k => k !== 'tk')]) {
    const g = GAENGE.find(x => x.k === k);
    if (g.w.some(w => ws.some(x => x === w || (w.length >= 4 && x.startsWith(w)) || (w.length >= 5 && x.includes(w))))) return k;
  }
  return 'sonst';
}

const einheitNorm = u => { const s = String(u || '').trim().toLowerCase(); return s === 'stk' || s === 'stück' || s === 'stueck' ? 'Stk' : s; };
const schluessel = x => `${normalize(x.name)}|${einheitNorm(x.einheit)}`;
let n = 0;
const neueId = () => `ek${Date.now().toString(36)}${(n++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** Freitext „2 Bananen“, „500 g Quark“, „Milch 1 l“, „Brot“ → Eintrag. */
export function eintragAusText(text) {
  const t = String(text || '').trim().replace(/\s+/g, ' ').slice(0, 80);
  if (!t) return null;
  const E = '(kg|g|ml|l|stk|stück|pck|packung|dose|dosen|flasche|flaschen|bund|becher|glas)';
  let m = t.match(new RegExp(`^(\\d+(?:[.,]\\d+)?)\\s*${E}?\\.?\\s+(.+)$`, 'i'));
  let menge = null, einheit = '', name = t;
  if (m) { menge = Number(m[1].replace(',', '.')); einheit = m[2] || ''; name = m[3]; }
  else if ((m = t.match(new RegExp(`^(.+?)\\s+(\\d+(?:[.,]\\d+)?)\\s*${E}?$`, 'i')))) { name = m[1]; menge = Number(m[2].replace(',', '.')); einheit = m[3] || ''; }
  einheit = einheitNorm(einheit);
  if (einheit === 'kg') { menge *= 1000; einheit = 'g'; }
  if (einheit === 'l') { menge *= 1000; einheit = 'ml'; }
  if (menge != null && !einheit) einheit = 'Stk';
  return { id: neueId(), name: name.trim(), menge, einheit, gang: gangVon(name), erledigt: false };
}

/** Neue Einträge zur Liste hinzufügen: Gleiches (Name + Einheit, noch offen) wird zusammengezählt. */
export function hinzufuegen(liste, neue) {
  const out = (liste || []).map(x => ({ ...x }));
  for (const raw of neue || []) {
    if (!raw?.name) continue;
    const x = { id: raw.id || neueId(), name: String(raw.name).trim().slice(0, 80), menge: raw.menge == null || !(raw.menge > 0) ? null : raw.menge, einheit: einheitNorm(raw.einheit), gang: raw.gang || gangVon(raw.name), erledigt: false, quelle: raw.quelle?.length ? [...raw.quelle] : undefined };
    const da = out.find(y => !y.erledigt && schluessel(y) === schluessel(x));
    if (!da) { if (!x.quelle) delete x.quelle; out.push(x); continue; }
    if (x.menge != null) da.menge = (da.menge || 0) + x.menge;
    if (x.quelle) da.quelle = [...new Set([...(da.quelle || []), ...x.quelle])];
  }
  return out;
}

/** Aus shoppingList() (Rezepte, Essensplan) → Einträge mit Quelle. */
export const ausZutaten = list => (list || []).map(x => ({ name: x.name, menge: x.amount || null, einheit: x.unit || 'g', quelle: x.from || [] }));

/** Nach Gängen gruppiert (Ladenreihenfolge), Offenes vor Erledigtem, innerhalb alphabetisch. */
export function nachGaengen(liste) {
  const offen = (liste || []).filter(x => !x.erledigt);
  const gruppen = new Map();
  for (const x of [...offen].sort((a, b) => a.name.localeCompare(b.name, 'de'))) { const g = GANG_ORDNUNG[x.gang] != null ? x.gang : 'sonst'; (gruppen.get(g) || gruppen.set(g, []).get(g)).push(x); }
  return [...gruppen].sort((a, b) => GANG_ORDNUNG[a[0]] - GANG_ORDNUNG[b[0]]).map(([k, items]) => ({ k, name: GAENGE[GANG_ORDNUNG[k]].name, items }));
}

/** Menge lesbar: 1500 g → „1,5 kg“, 3 Stk → „3“. */
export function mengeText(x) {
  if (x.menge == null) return '';
  const z = v => (Math.round(v * 10) / 10).toLocaleString('de-DE');
  if (x.einheit === 'g' && x.menge >= 1000) return `${z(x.menge / 1000)} kg`;
  if (x.einheit === 'ml' && x.menge >= 1000) return `${z(x.menge / 1000)} l`;
  return x.einheit === 'Stk' ? z(x.menge) : `${z(x.menge)} ${x.einheit}`.trim();
}

/** Text zum Teilen (WhatsApp, Notizen …): offene Einträge nach Gängen. */
export function alsText(liste) {
  const gs = nachGaengen(liste);
  if (!gs.length) return 'Einkaufsliste: alles erledigt.';
  return ['Einkaufsliste', ...gs.flatMap(g => ['', `${g.name}:`, ...g.items.map(x => `• ${mengeText(x) ? mengeText(x) + ' ' : ''}${x.name}`)])].join('\n');
}
