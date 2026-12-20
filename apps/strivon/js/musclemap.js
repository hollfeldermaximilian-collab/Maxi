// STRIVON – SVG-Muskelkarte (Vorder- und Rückansicht)
// muscleMapSVG({ values, selected, side }) liefert einen SVG-String.
// values: { [muscleId]: 0..1 } – 0 bzw. fehlend = neutral (nie grün), 1 = Akzentfarbe.
// Jede Muskelgruppe ist genau ein <path data-m="id"> (linke + rechte Seite als Teilpfade),
// fokussierbar (tabindex="0", role="button") und mit deutschem aria-label.

export const MUSCLES = [
  { id: 'chest', name: 'Brust' },
  { id: 'back', name: 'Rücken' },
  { id: 'shoulders', name: 'Schultern' },
  { id: 'triceps', name: 'Trizeps' },
  { id: 'biceps', name: 'Bizeps' },
  { id: 'forearms', name: 'Unterarme' },
  { id: 'core', name: 'Rumpf' },
  { id: 'glutes', name: 'Gesäß' },
  { id: 'quads', name: 'Quadrizeps' },
  { id: 'hamstrings', name: 'Hamstrings' },
  { id: 'calves', name: 'Waden' },
  { id: 'adductors', name: 'Adduktoren' },
  { id: 'abductors', name: 'Abduktoren' },
  { id: 'neck', name: 'Nacken' },
];

const NAME = Object.fromEntries(MUSCLES.map(m => [m.id, m.name]));
export function muscleName(id) { return NAME[id] || id; }

// Farbpaletten je Thema (Standard: dunkel). Das Thema kommt aus <html data-theme>, in Tests aus dem Parameter.
export const PALETTES = {
  dark: { body: '#262626', outline: '#3D3D3D', surface: '#2E2E2E', accent: '#22C55E', seam: '#1A1A1A', detail: '#474747', selected: '#F5F5F5' },
  light: { body: '#E6ECE8', outline: '#B9C6BE', surface: '#DCE4DF', accent: '#16A34A', seam: '#C9D3CD', detail: '#B4C1B9', selected: '#0F1A14' },
};
function pal(theme) {
  const t = theme || (typeof document !== 'undefined' && document.documentElement?.dataset?.theme) || 'dark';
  return PALETTES[t] || PALETTES.dark;
}

// ---------- Geometrie-Helfer ----------
const W = 200;
// Spiegelt einen Pfad (nur absolute Befehle M L C Q Z) an der vertikalen Mittelachse.
function mirror(d) {
  const tok = d.match(/[MLCQZ]|-?\d*\.?\d+/g);
  let out = [], i = 0, pair = 0;
  for (const t of tok) {
    if (/[MLCQZ]/.test(t)) { out.push(t); pair = 0; continue; }
    out.push(pair % 2 === 0 ? String(+(W - +t).toFixed(2)) : t);
    pair++; i++;
  }
  return out.join(' ');
}
const sym = (...ds) => ds.map(d => d + ' ' + mirror(d)).join(' ');

// ---------- Körper (beide Ansichten, symmetrisch) ----------
const HEAD = 'M 100 10 C 111 10 118 19 118 32 C 118 45 111 56 100 56 C 89 56 82 45 82 32 C 82 19 89 10 100 10 Z';
const TORSO_L = 'M 100 44 L 92 44 C 92 54 91.5 62 89.5 66.5 C 85 71.5 73 74.5 64 77.5 C 55.5 80.5 51.5 88.5 51.5 99.5 C 51.5 107.5 54.5 113.5 59 118 L 66 118 '
  + 'C 66 136 69 152 72.5 168 C 74 179 71 191 68.5 204 C 67 214 69 226 75 234 L 100 236 Z';
const ARM_L = 'M 58 86 C 51 92 48 104 48 116 C 46 130 44 144 44 156 C 42 170 38 194 36 214 C 35 222 34 228 34 232 '
  + 'C 32 240 29 250 31 258 C 33 264 41 263 43 256 C 45 249 46 240 45 232 C 46 226 47 220 48 214 '
  + 'C 51 196 55 180 57 168 C 60 152 63 134 66 116 C 67 104 66 92 58 86 Z';
const LEG_L = 'M 69.5 198 C 63.5 222 63 254 66.5 284 C 68 294 70 302 70 310 C 66.5 324 65.5 342 68.5 360 C 71 374 74.5 388 75.5 398 '
  + 'C 71 404 69 410 73 414 L 92 414 C 94 409 93 403 91 398 C 90.5 388 91.5 374 93 360 C 95.5 344 96 326 93.2 311 '
  + 'C 94 292 96 268 98 248 C 99 240 100 236 100 230 L 100 200 Z';
const BODY = [HEAD, sym(TORSO_L), sym(ARM_L), sym(LEG_L)];

// ---------- Muskeln Vorderseite (linke Bildhälfte, wird gespiegelt) ----------
const FRONT = {
  neck: sym(
    'M 91.2 60 C 90.8 63.5 90 66 88.4 68 C 83 71.5 74 73.8 66.5 76.6 C 73 77.2 81.5 76.2 88.2 74.4 C 92 72.2 93 66.5 93 61 Z',
    'M 93.6 55 C 94.2 60 96 65.5 98.6 70 L 96.8 70.6 C 94.4 66.5 92.8 61.5 92.4 56 Z',
  ),
  shoulders: sym('M 64 79.5 C 56 82 52 89 52 99 C 52 106 54 111 57 114.5 C 60 106 63 99 68 93.5 C 71 89.5 72 85 69.5 80.5 C 68 79.6 66 79.3 64 79.5 Z'),
  chest: sym('M 98.6 84 C 91 81.5 81 81.5 72.5 84 C 70 88 67.5 94 66 101 C 65 107 66 112 68.5 116 C 73 121.5 80 124.5 87 125 C 92.5 125.4 96.5 123.5 98.6 120.5 Z'),
  biceps: sym('M 58.5 117.5 C 53.5 123 50.5 134 50 145 C 49.8 151 51 156 53.5 158.5 C 57.5 153 60.5 141 62.3 128 C 62.8 123.5 61.5 119.5 58.5 117.5 Z'),
  forearms: sym('M 47.5 163 C 43.5 175 40.5 193 38.8 211 C 38.4 217 39.4 222 41.6 224 C 44.5 212 49 196 53 182 C 55 175 56 169 54.6 165 C 52.5 162.5 49.8 162 47.5 163 Z'),
  core: sym(
    // gerader Bauchmuskel
    'M 98.6 128 L 89.6 128 C 88 148 87.8 172 89.2 196 C 91.5 205 95 211 98.6 214 Z',
    // schräge Bauchmuskeln + Sägemuskel
    'M 86.6 129 C 82 128 77 129.5 72.5 133.5 C 72.5 146 74 158 76.5 169 C 78 180 78.5 191 81.5 201 C 84 204 86.2 203 87 199 C 85.2 176 85 152 86.6 129 Z',
    // Sägemuskel-Andeutung
    'M 70.2 121 C 72.5 122.5 75 124.5 77 127.5 C 74.5 128.2 72.2 129.6 70.6 131.4 C 70.2 128 70 124.5 70.2 121 Z',
  ),
  abductors: sym('M 71 203 C 67 212 65.5 222 66.5 233 C 68.5 226 71.5 217 76.5 209.5 C 75 206 73 204 71 203 Z'),
  quads: sym(
    'M 77 212 C 71 228 67.5 250 68.5 270 C 69.5 283 72.5 293 78 299 C 82 300.5 86 299.5 88.5 296.5 C 89.5 285 90 270 89.5 256 C 89 238 85 223 77 212 Z',
    'M 91.5 268 C 95.5 276 96 287 92.5 296 C 91 298.5 89.5 299 89.5 297 C 90.5 287 90.5 277 91.5 268 Z',
  ),
  adductors: sym('M 97.8 230 C 94.5 237 92 248 91 262 C 91 264 91.6 265.5 92.6 264 C 95.4 254 97.4 244 98.6 236 Z'),
  calves: sym(
    'M 70.6 318 C 67.8 328 67.4 342 70 356 C 71.4 359.6 73.4 359 74 355.6 C 74.6 343 74.4 330 73.4 320 C 72.8 317.2 71.6 316.4 70.6 318 Z',
    'M 92.8 316 C 94.8 328 94.8 342 92.6 355 C 91.6 358.2 90 358 89.8 355.4 C 89.6 343 89.8 330 91 318 C 91.3 315.8 92.2 315 92.8 316 Z',
  ),
};
// dekorative Linien (nicht interaktiv)
const FRONT_DETAIL = [
  'M 100 128 L 100 213',
  sym('M 89.6 145.5 C 93 146.5 96 146.5 98.6 145.8', 'M 89.2 163 C 93 164 96 164 98.6 163.4', 'M 89.4 181 C 93 182 96 182 98.6 181.4'),
  sym('M 76 304 C 79 309 87 309 90 304'), // Kniescheiben-Andeutung
];

// ---------- Muskeln Rückseite ----------
const BACK = {
  neck: sym('M 99.6 55 C 96.5 58 93.5 61.5 91.6 66.5 C 86 71 75 74.5 64.5 78.2 C 70 82 78 86.5 86.6 92.2 C 91.5 94.6 96 97.6 99.6 101 Z'),
  shoulders: sym('M 63.5 80 C 56 82 52 89 52 99 C 52 105.5 54 111 57 114 C 60.5 105 65 98 71.5 92.5 C 70.5 86.5 67.5 81.5 63.5 80 Z'),
  back: sym(
    // mittlerer/unterer Trapez
    'M 99.6 103.5 C 95.5 100 91 97 86.4 94.6 C 82.6 96.6 80.4 100 80.6 104.6 C 86.4 122 92.8 141 99.6 160 Z',
    // Untergräten-/großer Rundmuskel (Schulterblatt)
    'M 73.6 94.6 C 68.6 99 66.2 105 66.4 112 C 70.6 115.2 75 116.4 79.8 115.4 C 78.6 108.8 78 102 78.6 97.6 C 77 96.2 75.4 95.2 73.6 94.6 Z',
    // Latissimus
    'M 66.6 117.4 C 66.8 135 69.6 152 73.6 167 C 76.4 179 80.6 188.6 88.6 195.6 C 90.6 196.4 92.4 195.6 92.6 193 C 92.6 180 92.4 170 92 162 C 90.6 152 88.4 140 86.2 130 C 84.4 124 82.4 120 81.4 117.6 C 76.6 119 71.4 118.8 66.6 117.4 Z',
    // Rückenstrecker
    'M 98.6 160.5 C 96 170 94.4 181 94.4 194 C 95.4 200.5 97.4 204 98.6 205 Z',
  ),
  triceps: sym('M 57 115.5 C 51.5 121 48.5 132 48 144 C 47.8 151 49.5 156.5 52.5 159 C 56.5 153 60 141 62.5 128 C 63 122.5 61 117.5 57 115.5 Z'),
  forearms: sym('M 47.5 163 C 43.5 175 40.5 193 38.8 211 C 38.4 217 39.4 222 41.6 224 C 44.5 212 49 196 53 182 C 55 175 56 169 54.6 165 C 52.5 162.5 49.8 162 47.5 163 Z'),
  abductors: sym('M 72.5 196.5 C 67.5 202 65.5 211 66.2 222 C 69.5 214 75 207.5 85 203 C 81 199 76.5 196.5 72.5 196.5 Z'),
  glutes: sym('M 98.6 208 C 93 203.5 84 203.5 77 208 C 70.5 214 68.5 225 71.5 234 C 75.5 242 85 245.5 93 244 C 96 243.5 98 242 98.6 240 Z'),
  hamstrings: sym(
    'M 72.5 249 C 69 264 68.5 281 72 296 C 74.5 299.5 78.5 299 80.8 295 C 82.2 280 82.6 264 82 250.5 C 79 249.5 75.5 249 72.5 249 Z',
    'M 84.8 251 C 85.6 266 85.6 281 84.6 295.5 C 87.5 299 91.5 297.5 93 292.5 C 94.6 278 95.8 263 96.6 249 C 92.5 250.5 88.5 251.2 84.8 251 Z',
  ),
  calves: sym(
    'M 72.2 314 C 68.2 323 67 336 69.4 349 C 71 356 74.6 360 78.4 356.6 C 80.2 344 80.6 328 79.8 315.4 C 77.4 313 74.6 312.6 72.2 314 Z',
    'M 82.8 314.6 C 82.6 328 82.8 343 84 357 C 88 362.4 92.2 357.4 93.4 348 C 95 336 94.6 323 92.4 314.4 C 89.2 312.6 85.8 312.8 82.8 314.6 Z',
  ),
};
const BACK_DETAIL = [
  'M 100 56 L 100 206',
  sym('M 84 362 C 84 374 84.5 386 85 396'), // Achillessehne
  sym('M 79 304 C 82 307 86 307 89 304'),   // Kniekehle
  sym('M 98.6 208 L 98.6 240'),
];

const VIEW = { front: { m: FRONT, d: FRONT_DETAIL, label: 'Vorderseite' }, back: { m: BACK, d: BACK_DETAIL, label: 'Rückseite' } };

// ---------- Farbe & Beschreibung ----------
const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
export function heatColor(v, theme) {
  const C = pal(theme);
  const t = Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0;
  if (t === 0) return C.surface;
  const A = hex(C.surface), B = hex(C.accent);
  return '#' + A.map((a, i) => Math.round(a + (B[i] - a) * t).toString(16).padStart(2, '0')).join('');
}
function describe(v) {
  if (v === undefined || v === null || !Number.isFinite(+v)) return 'keine Daten';
  const t = Math.min(1, Math.max(0, +v));
  if (t === 0) return '0 %, nicht beansprucht';
  const lvl = t < 0.34 ? 'gering' : t < 0.67 ? 'mittel' : 'hoch';
  return `${Math.round(t * 100)} %, ${lvl}`;
}
const esc = s => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

export function muscleMapSVG({ values = {}, selected = null, side = 'front', theme = null } = {}) {
  const C = pal(theme);
  const view = VIEW[side] || VIEW.front;
  const body = BODY.map(d => `<path d="${d}"/>`).join('');
  const order = MUSCLES.map(m => m.id).filter(id => view.m[id]);
  // ausgewählte Gruppe zuletzt zeichnen, damit der Rahmen oben liegt
  const sorted = order.filter(id => id !== selected).concat(order.includes(selected) ? [selected] : []);
  const muscles = sorted.map(id => {
    const sel = id === selected;
    const v = values[id];
    const label = `${muscleName(id)}: ${describe(v)}`;
    return `<path d="${view.m[id]}" data-m="${id}" tabindex="0" role="button" aria-label="${esc(label)}"`
      + (sel ? ' aria-pressed="true"' : '')
      + ` fill="${heatColor(+v, theme)}" stroke="${sel ? C.selected : C.seam}" stroke-width="${sel ? 2 : 0.7}" stroke-linejoin="round"`
      + (sel ? ' vector-effect="non-scaling-stroke"' : '')
      + ` style="cursor:pointer;outline:none"><title>${esc(label)}</title></path>`;
  }).join('');
  const details = view.d.map(d => `<path d="${d}"/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 420" class="musclemap" data-side="${side === 'back' ? 'back' : 'front'}" role="group" aria-label="Muskelkarte ${view.label}">`
    + `<g fill="${C.body}" stroke="${C.outline}" stroke-width="2.2" stroke-linejoin="round">${body}</g>`
    + `<g fill="${C.body}" stroke="none">${body}</g>`
    + `<g>${muscles}</g>`
    + `<g fill="none" stroke="${C.detail}" stroke-width="0.9" stroke-linecap="round" pointer-events="none">${details}</g>`
    + `</svg>`;
}
