// Startseite als Widget-Raster: Karten-Verzeichnis, Größen, Reihenfolge, Raster-Packen und das Einsortieren neuer Karten.
// Rein (ohne DOM): getestet in tests/startlayout.test.mjs. Oberfläche: views/startanpassen.js, Einbindung: views/today.js.
//
// Neue Karten anderer Module melden sich mit registerStartCard({ key, title, render, sizes, size, after, default }) an.
// Wer sie noch nie gesehen hat, bekommt sie automatisch hinter `after` (bzw. ans Ende); wer eine Karte entfernt hat,
// bekommt sie nicht ungefragt zurück („gesehen“-Liste im Layout).

/** Größen: Breite × Höhe in Rasterzellen. Handy: 2 Spalten, Tablet 4, Desktop 6. */
export const SIZES = Object.freeze({
  s: Object.freeze({ w: 1, h: 1, label: 'Klein', dim: '1 × 1' }),
  t: Object.freeze({ w: 1, h: 2, label: 'Hoch', dim: '1 × 2' }),
  m: Object.freeze({ w: 2, h: 1, label: 'Mittel', dim: '2 × 1' }),
  l: Object.freeze({ w: 2, h: 2, label: 'Groß', dim: '2 × 2' })
});
/** Von klein nach groß (für „größer/kleiner ziehen“). */
const ORDER = ['s', 't', 'm', 'l'];

const REGISTRY = new Map();
let seq = 0;

/** Karte anmelden. render(size, ctx) → HTML (leer = Karte gerade nicht sinnvoll, wird übersprungen). */
export function registerStartCard(def) {
  if (!def || typeof def.key !== 'string' || !/^[a-z][a-z0-9_-]{1,31}$/.test(def.key) || typeof def.render !== 'function') throw new Error('registerStartCard: key und render nötig');
  const sizes = (Array.isArray(def.sizes) ? def.sizes : ['m']).filter(s => SIZES[s]);
  const card = {
    key: def.key, title: String(def.title || def.key), icon: def.icon || 'spark', desc: def.desc || '',
    render: def.render, mount: typeof def.mount === 'function' ? def.mount : null,
    sizes: sizes.length ? sizes : ['m'],
    size: sizes.includes(def.size) ? def.size : (sizes.includes('m') ? 'm' : sizes[0] || 'm'),
    after: def.after || null, default: def.default !== false, available: typeof def.available === 'function' ? def.available : () => true,
    seq: seq++
  };
  REGISTRY.set(card.key, card);
  return card;
}
export function startCards() { return [...REGISTRY.values()].sort((a, b) => a.seq - b.seq); }
export function startCard(key) { return REGISTRY.get(key) || null; }
/** Nur für Tests. */
export function _resetRegistry() { REGISTRY.clear(); seq = 0; }

/** Erlaubte Größe einer Karte: gewünschte, sonst die nächstgelegene erlaubte, sonst die Standardgröße. */
export function validSize(card, s) {
  if (!card) return SIZES[s] ? s : 'm';
  if (card.sizes.includes(s)) return s;
  if (!SIZES[s]) return card.size;
  return sizeForCells(card, SIZES[s].w, SIZES[s].h); // nächste nach Breite/Höhe (Hoch → Klein: gleiche Spalte)
}

/** Nächste erlaubte Größe größer (+1) bzw. kleiner (−1); am Ende bleibt sie. */
export function stepSize(card, s, dir) {
  const allowed = ORDER.filter(k => card.sizes.includes(k));
  const i = allowed.indexOf(validSize(card, s));
  return allowed[Math.max(0, Math.min(allowed.length - 1, i + (dir > 0 ? 1 : -1)))];
}

/** Aus einem Wunsch in Zellen (z. B. beim Eckgriff-Ziehen) die passendste erlaubte Größe. */
export function sizeForCells(card, w, h) {
  const want = { w: Math.max(1, Math.min(2, Math.round(w))), h: Math.max(1, Math.min(2, Math.round(h))) };
  const exact = card.sizes.find(k => SIZES[k].w === want.w && SIZES[k].h === want.h);
  if (exact) return exact;
  return [...card.sizes].sort((a, b) => (Math.abs(SIZES[a].w - want.w) + Math.abs(SIZES[a].h - want.h)) - (Math.abs(SIZES[b].w - want.w) + Math.abs(SIZES[b].h - want.h)) || ORDER.indexOf(a) - ORDER.indexOf(b))[0];
}

/** Standard-Layout: Karten mit default:true – ohne `after` in Anmelde-Reihenfolge, mit `after` dahinter einsortiert. */
export function defaultLayout(cards = startCards(), keys = null) {
  let list;
  if (keys) list = keys.map(k => cards.find(c => c.key === k)).filter(Boolean);
  else {
    const on = cards.filter(c => c.default);
    list = on.filter(c => !c.after || !on.some(x => x.key === c.after));
    for (const c of on.filter(c => c.after && on.some(x => x.key === c.after))) {
      const at = list.findIndex(x => x.key === c.after);
      if (at >= 0) list.splice(at + 1, 0, c); else list.push(c);
    }
  }
  return { v: 1, items: list.map(c => ({ k: c.key, s: c.size })), seen: cards.map(c => c.key) };
}

/** Altes Format (prefs.dashboard = ['today', …]) → neues Layout; „gesehen“ = alle damals bekannten Karten. */
export function migrateDashboard(dashboard, known = []) {
  const keys = Array.isArray(dashboard) ? dashboard.filter(k => typeof k === 'string') : [];
  return { v: 1, items: [...new Set(keys)].map(k => ({ k, s: null })), seen: [...new Set([...known, ...keys])] };
}

/**
 * Gespeichertes Layout + bekannte Karten → { items: [{k, s, card}], hidden: [card], layout } (layout = zu speichern).
 * - Größen werden auf erlaubte Werte gebracht (s: null → Standardgröße).
 * - Unbekannte Schlüssel bleiben im gespeicherten Layout (Modul evtl. noch nicht geladen), erscheinen aber nicht.
 * - Neue Karten (nicht in seen, default:true) werden hinter `after` eingefügt; fehlt der, ans Ende.
 */
export function resolveLayout(saved, cards = startCards()) {
  const byKey = new Map(cards.map(c => [c.key, c]));
  const src = saved && Array.isArray(saved.items) ? saved : defaultLayout(cards);
  const seen = new Set(Array.isArray(src.seen) ? src.seen : []);
  const stored = [];
  const dup = new Set();
  for (const it of src.items) {
    const k = typeof it === 'string' ? it : it?.k;
    if (typeof k !== 'string' || dup.has(k)) continue;
    dup.add(k);
    stored.push({ k, s: typeof it === 'object' && it ? it.s : null });
  }
  let added = false;
  for (const c of cards) {
    if (seen.has(c.key) || dup.has(c.key) || !c.default) continue;
    const at = c.after ? stored.findIndex(x => x.k === c.after) : -1;
    const entry = { k: c.key, s: c.size };
    if (at >= 0) stored.splice(at + 1, 0, entry); else stored.push(entry);
    dup.add(c.key); added = true;
  }
  for (const c of cards) seen.add(c.key);
  const norm = stored.map(x => { const c = byKey.get(x.k); return { k: x.k, s: c ? validSize(c, x.s || c.size) : (SIZES[x.s] ? x.s : null) }; });
  const items = norm.filter(x => byKey.has(x.k)).map(x => ({ ...x, card: byKey.get(x.k) }));
  const shown = new Set(items.map(x => x.k));
  return { items, hidden: cards.filter(c => !shown.has(c.key)), layout: { v: 1, items: norm, seen: [...seen] }, added };
}

/** Karte in der Reihenfolge verschieben (Index in der sichtbaren Liste). */
export function moveItem(items, from, to) {
  const out = items.slice();
  if (from < 0 || from >= out.length) return out;
  const [x] = out.splice(from, 1);
  out.splice(Math.max(0, Math.min(out.length, to)), 0, x);
  return out;
}

/**
 * Raster packen: jede Karte in Reihenfolge an die erste freie Stelle (zeilenweise, wie iOS-Widgets).
 * items: [{k, s}] → [{k, s, x, y, w, h}] (0-basiert) und rows = Höhe in Zellen.
 * Kleine Karten füllen Lücken nur, wenn die Reihenfolge es erlaubt (keine Karte überholt eine frühere).
 */
export function packGrid(items, cols = 2) {
  cols = Math.max(1, Math.floor(cols) || 2);
  const taken = []; // taken[y][x]
  const free = (x, y, w, h) => { for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) if (taken[yy]?.[xx]) return false; return true; };
  const mark = (x, y, w, h) => { for (let yy = y; yy < y + h; yy++) { taken[yy] = taken[yy] || []; for (let xx = x; xx < x + w; xx++) taken[yy][xx] = true; } };
  const out = [];
  let cy = 0, cx = 0; // Lesezeiger: spätere Karten nie vor früheren
  for (const it of items) {
    const sz = SIZES[it.s] || SIZES.m;
    const w = Math.min(cols, sz.w), h = sz.h;
    let px = -1, py = -1;
    for (let y = cy; py < 0; y++) {
      for (let x = y === cy ? cx : 0; x + w <= cols; x++) if (free(x, y, w, h)) { px = x; py = y; break; }
    }
    mark(px, py, w, h);
    out.push({ ...it, x: px, y: py, w, h });
    cy = py; cx = px + w;
    if (cx >= cols) { cy++; cx = 0; }
  }
  const rows = out.reduce((m, r) => Math.max(m, r.y + r.h), 0);
  return { cells: out, rows, cols };
}

/** Spaltenzahl nach Breite des Rasters (px). */
export const colsFor = width => (width >= 1080 ? 6 : width >= 680 ? 4 : 2);

/** Für das Speichern: nur {k, s}, auch unbekannte (nicht geladene) Karten behalten. */
export function toSaved(items, prev) {
  const shown = items.map(x => ({ k: x.k, s: x.s }));
  const known = new Set(shown.map(x => x.k));
  const keep = (prev?.items || []).filter(x => x && typeof x.k === 'string' && !REGISTRY.has(x.k) && !known.has(x.k));
  return { v: 1, items: [...shown, ...keep], seen: [...new Set([...(prev?.seen || []), ...startCards().map(c => c.key)])] };
}
