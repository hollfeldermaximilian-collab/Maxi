// STRIVON Coach – die Figur „Strivon“: ein junger, athletischer schwarzer Panther als animierbares SVG.
// Gezeichnet als zusammenhängende Figur (Körper mit Brust, Sixpack und Beinen aus einer Form, muskulöse Arme
// je Pose, Kopf mit Wangenfell). Licht: kühler Glanz von links oben, grünes STRIVON-Randlicht von rechts.
// Stimmungen setzen nur CSS-Klassen (strivon-coach.css). Keine Abhängigkeiten, keine Inline-Skripte.
// In der App: Figur aus der Design-Sitzung (unverändert bis auf reduced()); eingebunden über js/coachfigure.js.
// Auftritt, Abgang und Position macht der Wrapper (coachbuddy.css), nicht die Figur.

const W = 360;
const mirror = s => `<g transform="matrix(-1 0 0 1 ${W} 0)">${s}</g>`;
let seq = 0;

export const ACCENT = { base: '#22C55E', hi: '#4ADE80', light: '#86EFAC', deep: '#15803D' };

export const PAL = {
  fur: '#1C1F26', shade: '#0A0B0E', line: '#000000', sheen: '#7D8BA6', rim: '#2AB868',
  muzzle: '#272B34', inner: '#4A2D38', brow: '#77839A', nose: '#050506',
  mouth: '#3D0B16', tongue: '#F27A93', blush: '#FB7185', sclera: '#F7FBF8'
};

export const MOODS = {
  idle: { name: 'Bereit', when: 'Grundhaltung: atmet, blinzelt, schaut deinem Finger oder der Maus nach.' },
  hallo: { name: 'Hallo', when: 'Erster Start, Begrüßung im Onboarding, „Coach fragen“ geöffnet.' },
  spricht: { name: 'Spricht', when: 'Während eine Antwort erscheint oder vorgelesen wird.' },
  denkt: { name: 'Denkt nach', when: 'Während die KI antwortet oder ein Plan berechnet wird.' },
  jubelt: { name: 'Jubelt', when: 'Training geschafft, neuer Rekord (PR), Wochenziel erreicht.' },
  power: { name: 'Power', when: 'Vor dem schweren Satz, Start einer Einheit, Coach-Stil „Streng“.' },
  pfeift: { name: 'Pfeift an', when: 'Pause vorbei – nächster Satz. Erinnerung an das heutige Training.' },
  schlaeft: { name: 'Ruhetag', when: 'Ruhetag im Plan, Erholung, spät am Abend.' }
};

/** Grundstimmung je Coach-Stil der App (prefs.coachStyle). */
export const STYLE_MOOD = { locker: 'hallo', streng: 'power', sachlich: 'idle' };

const OL = `stroke="${PAL.line}" stroke-width="7" stroke-linejoin="round" paint-order="stroke"`;
const fill = 'fill="url(#ID-fur)"';
// lit(): Form mit Kontur + Lichtsichel. Unten liegt die Lichtfarbe, darüber dieselbe Form um (dx, dy) versetzt
// im Fell-Ton, auf die Form beschnitten – sichtbar bleibt eine Sichel genau an der Kante.
function makeLit(clips) {
  return (d, key, color, dx, dy) => {
    if (!clips.has(key)) clips.set(key, `<clipPath id="ID-c-${key}"><path d="${d}"/></clipPath>`);
    return `<path d="${d}" fill="${color}" ${OL}/><g clip-path="url(#ID-c-${key})"><path d="${d}" transform="translate(${dx} ${dy})" fill="url(#ID-fur)"/></g>`;
  };
}
const lightLine = (d, c, w = 5, o = .55) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" opacity="${o}"/>`;

// ------------------------------------------------------------------ Geometrie
const r1 = n => Math.round(n * 10) / 10;
/** Weiche geschlossene Kurve durch Punkte (Catmull-Rom → kubische Bézier). */
function smooth(P, closed = true) {
  const n = P.length, g = i => P[closed ? (i + n) % n : Math.max(0, Math.min(n - 1, i))];
  let d = `M${r1(P[0][0])} ${r1(P[0][1])}`;
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const p0 = g(i - 1), p1 = g(i), p2 = g(i + 1), p3 = g(i + 2);
    d += ` C${r1(p1[0] + (p2[0] - p0[0]) / 6)} ${r1(p1[1] + (p2[1] - p0[1]) / 6)} ${r1(p2[0] - (p3[0] - p1[0]) / 6)} ${r1(p2[1] - (p3[1] - p1[1]) / 6)} ${r1(p2[0])} ${r1(p2[1])}`;
  }
  return closed ? `${d} Z` : d;
}
const mx = ([x, y]) => [W - x, y];
/** Symmetrische Form aus der linken Hälfte (von oben Mitte bis unten Mitte). */
const sym = half => smooth([...half, ...half.slice(1, -1).reverse().map(mx)]);
/** Lokales Koordinatensystem entlang einer Mittellinie S mit Breiten Wd (Zahl = gesamt, [l, r] = halbe Breite je Seite).
 *  at(i, u, v): Punkt bei Stützstelle i, u quer (±1 = Rand), v längs (in halben Breiten). */
function frame(S, Wd) {
  const n = S.length;
  const tan = i => { const a = S[Math.max(0, i - 1)], b = S[Math.min(n - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; };
  const half = (i, u) => { const w = Wd[i]; if (!Array.isArray(w)) return w / 2; return u > 0 ? w[0] : u < 0 ? w[1] : (w[0] + w[1]) / 2; };
  return (i, u, v) => { const [tx, ty] = tan(i), [x, y] = S[i], h = half(i, u); return [x + (-ty * u + tx * v) * h, y + (tx * u + ty * v) * h]; };
}
/** Gliedmaße als eine weiche Form mit runden Enden. */
function limb(S, Wd) {
  const n = S.length, at = frame(S, Wd), c = Math.SQRT1_2, L = [], R = [];
  for (let i = 0; i < n; i++) L.push(at(i, 1, 0));
  for (let i = n - 1; i >= 0; i--) R.push(at(i, -1, 0));
  return smooth([...L, at(n - 1, c, c), at(n - 1, 0, 1), at(n - 1, -c, c), ...R, at(0, -c, -c), at(0, 0, -1), at(0, c, -c)]);
}
/** Zwei kurze Zehenlinien an der Pfote (Ende der Gliedmaße). */
function pawLines(S, Wd) {
  const at = frame(S, Wd), i = S.length - 1, f = ([x, y]) => `${r1(x)} ${r1(y)}`;
  return [-0.34, 0.34].map(u => `M${f(at(i, u, 0.42))} L${f(at(i, u * 0.9, 0.92))}`).join(' ');
}

// Athletischer Körper aus einer Form: Trapez, runde Schultern, breiter Rücken, schmale Taille, kräftige Beine.
const BODY = sym([[180, 204], [156, 206], [134, 215], [114, 227], [98, 237], [87, 251], [85, 267], [91, 282], [103, 292],
  [113, 306], [123, 320], [131, 332], [131, 342], [124, 351], [117, 361], [112, 370], [100, 374], [92, 382], [100, 391],
  [124, 391], [146, 388], [158, 380], [164, 368], [171, 358], [180, 354]]);
// Muskel-Zeichnung (linke Seite; rechts gespiegelt)
const PEC_SHADOW = [[180, 266], [162, 274], [140, 274], [118, 266], [100, 252], [106, 270], [126, 285], [152, 291], [180, 285]];
const LAT_SHADOW = [[103, 292], [113, 306], [123, 320], [131, 332], [141, 326], [131, 310], [119, 297]];
const MUSCLE_LINES = [
  [[180, 238], [180, 270]],                                   // Brustbein
  [[180, 292], [180, 318], [180, 346]],                       // Mittellinie Bauch
  [[155, 303], [167, 306], [178, 304]],                       // Bauch, obere Reihe
  [[157, 321], [168, 324], [178, 322]],                       // Bauch, mittlere Reihe
  [[152, 289], [150, 305], [154, 324], [162, 343]],           // Außenkante Bauch
  [[139, 330], [151, 342], [166, 353]],                       // V-Linie
  [[141, 351], [149, 362], [152, 374]]                        // Oberschenkel
];
const SHEEN_LINES = [
  [[116, 252], [138, 243], [164, 243]],                       // Brust
  [[158, 295], [166, 292], [174, 293]], [[160, 312], [167, 310], [174, 311]], [[162, 330], [168, 328], [174, 329]], // Bauch
  [[94, 258], [100, 246], [112, 237]]                         // Schulter
];

// ------------------------------------------------------------------ Formen
const HEAD = 'M180 72 C232 72 270 100 278 140 C281 154 284 166 290 176 L303 185 C293 187 288 190 284 193 L297 205 C287 207 281 209 276 211 L284 223 C276 223 269 224 263 227 C242 242 212 248 180 248 C148 248 118 242 97 227 C91 224 84 223 76 223 L84 211 C79 209 73 207 63 205 L76 193 C72 190 67 187 57 185 L70 176 C76 166 79 154 82 140 C90 100 128 72 180 72 Z';
const TAIL = 'M230 334 C268 342 298 328 302 298 C305 276 298 260 310 246 C318 238 334 240 337 252 C326 249 318 256 318 268 C318 290 322 320 300 342 C280 360 250 361 226 352 Z';
const EAR = 'M100 116 C92 86 98 62 116 56 L121 63 L126 55 C142 54 153 67 158 82 Z';
const EAR_IN = 'M110 104 C106 84 112 70 122 68 C134 68 142 76 147 87 Z';
// Kopf: um (180 50) auf 86 % verkleinert – Platz für Brust und Schultern.
const HEAD_T = 'matrix(.86 0 0 .86 25.2 7)';
const BAND = 'M60 106 Q180 56 300 106 L300 126 Q180 80 60 126 Z';

// Arme: je Pose eigene Teile (Mittellinie + Breiten → eine weiche Form), links gezeichnet, rechts gespiegelt.
// Drehpunkt Schulter (98 266). Reihenfolge = Zeichenreihenfolge; cls = eigenes Gelenk für Bewegungen.
const UP_ARM = [42, 53, 34];
const FORE = [34, 40, 28, 44, 38];
const POSES = {
  hip: [
    { k: 'hip-f', S: [[68, 300], [82, 318], [100, 328], [116, 333], [126, 335]], W: FORE },
    { k: 'hip-u', S: [[98, 268], [82, 284], [68, 300]], W: UP_ARM }],
  rest: [
    { k: 'rest', S: [[98, 266], [93, 284], [90, 301], [91, 317], [95, 331], [98, 341], [100, 349]], W: [[21, 19], [26, 20], [18, 16], [22, 17], [14, 14], [21, 21], [19, 19]] }],
  wave: [
    { k: 'wave-f', cls: 'fa fa-wave', S: [[62, 272], [60, 252], [61, 232], [62, 218], [63, 205]], W: [34, 39, 28, 46, 40] },
    { k: 'wave-u', S: [[98, 268], [80, 272], [62, 272]], W: UP_ARM }],
  chin: [
    { k: 'chin-u', S: [[98, 268], [108, 286], [122, 300]], W: UP_ARM },
    { k: 'chin-f', cls: 'fa fa-chin', S: [[122, 300], [136, 282], [148, 262], [156, 248], [162, 238]], W: FORE }],
  gesture: [
    { k: 'gest-f', cls: 'fa fa-gesture', S: [[94, 302], [76, 302], [60, 298], [48, 294], [38, 292]], W: FORE },
    { k: 'gest-u', S: [[98, 268], [94, 286], [94, 302]], W: UP_ARM }],
  flex: [
    { k: 'flex-f', S: [[58, 254], [53, 234], [50, 215], [49, 200], [50, 188]], W: [[20, 20], [24, 19], [15, 15], [24, 24], [21, 21]] },
    { k: 'flex-u', cls: 'bicep', S: [[98, 266], [86, 258], [72, 254], [58, 254]], W: [[22, 22], [34, 20], [28, 19], [19, 19]] }],
  up: [
    { k: 'up', S: [[100, 264], [86, 245], [72, 227], [64, 209], [58, 193], [54, 181], [52, 171]], W: [[21, 21], [21, 24], [18, 18], [18, 20], [15, 15], [22, 22], [20, 20]] }]
};
const ARM_D = Object.fromEntries(Object.entries(POSES).map(([k, parts]) => [k, parts.map(p => ({ ...p, d: limb(p.S, p.W), paw: p.k.endsWith('-u') ? '' : pawLines(p.S, p.W) }))]));
const FRONT_POSES = Object.keys(POSES);

function armSet(lit, poses, side) {
  const c = side === 'l' ? PAL.sheen : PAL.rim;
  const g = poses.map(k => `<g class="pose p-${k}"><g class="pose-o">${ARM_D[k].map(p => {
    const shape = lit(p.d, p.k, c, 4, -2) + (p.paw ? `<path d="${p.paw}" fill="none" stroke="${PAL.sheen}" stroke-width="2.4" stroke-linecap="round" opacity=".45"/>` : '');
    return p.cls ? `<g class="${p.cls}">${shape}</g>` : shape;
  }).join('')}</g></g>`).join('');
  return side === 'l' ? `<g class="arm arm-l">${g}</g>` : mirror(`<g class="arm arm-r">${g}</g>`);
}

function eye(side) {
  const L = side === 'l';
  const X = x => (L ? x : W - x);
  const d = (s) => s.replace(/(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g, (m, x, y) => `${X(+x)} ${y}`);
  const white = d('M114 160 C113 141 127 129 144 130 C160 131 169 143 169 158 C169 175 157 187 141 187 C125 187 115 177 114 160 Z');
  const lidEdge = d('M110 147 C122 139 136 135 150 137 C160 139 166 143 172 149');
  const lid = d('M104 96 L176 96 L176 150 L172 148 C166 142 160 138 150 136 C136 134 122 138 112 146 L104 148 Z');
  const ix = X(143), cx = X(141);
  return `<g class="eye eye-${side}">
    <circle class="eye-glow" cx="${cx}" cy="158" r="46" fill="url(#ID-glow)"/>
    <path d="${white}" fill="${PAL.sclera}"/>
    <g clip-path="url(#ID-e${side})">
      <g class="look">
        <circle cx="${ix}" cy="160" r="18.5" fill="url(#ID-iris)"/>
        <ellipse cx="${ix}" cy="161" rx="7.5" ry="10.5" fill="#030405"/>
        <circle cx="${ix - 7}" cy="151" r="6" fill="#fff"/>
        <circle cx="${ix + 7}" cy="168" r="2.6" fill="#fff"/>
      </g>
      <g class="lid"><path d="${lid}" fill="${PAL.fur}"/><path d="${lidEdge}" fill="none" stroke="${PAL.line}" stroke-width="3.5" stroke-linecap="round"/></g>
    </g>
    <path d="${white}" fill="none" stroke="${PAL.line}" stroke-width="3.5"/>
    <path d="${d('M116 151 C117 137 129 129 144 130 C158 131 166 140 168 151')}" fill="none" stroke="${PAL.line}" stroke-width="5.5" stroke-linecap="round"/>
  </g>`;
}

const BROW_L = 'M116 122 C126 112 146 110 162 118 C164 121 162 124 158 123 C146 118 130 119 120 127 C116 129 113 125 116 122 Z';

const MOUTHS = `
  <g class="mo mo-smirk"><path d="M165 213 C171 219 177 218 180 212 C184 219 193 220 199 210" fill="none" stroke="${PAL.line}" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M187 217 L190 225 L193.5 216" fill="#fff" stroke="${PAL.line}" stroke-width="1.8" stroke-linejoin="round"/></g>
  <g class="mo mo-smile"><path d="M164 211 C172 214 188 214 196 211 C195 226 189 233 180 233 C171 233 165 226 164 211 Z" fill="${PAL.mouth}" stroke="${PAL.line}" stroke-width="3.2" stroke-linejoin="round"/>
    <path d="M171 228 C175 222 185 222 189 228 C186 232 183 233 180 233 C177 233 174 232 171 228 Z" fill="${PAL.tongue}"/>
    <path d="M168 212 L171 218 L174 213 Z M186 213 L189 218 L192 212 Z" fill="#fff"/></g>
  <g class="mo mo-open"><g class="talk"><path d="M165 211 C172 209 188 209 195 211 C195 228 189 236 180 236 C171 236 165 228 165 211 Z" fill="${PAL.mouth}" stroke="${PAL.line}" stroke-width="3.2" stroke-linejoin="round"/>
    <path d="M171 231 C175 225 185 225 189 231 C186 235 183 236 180 236 C177 236 174 235 171 231 Z" fill="${PAL.tongue}"/>
    <path d="M169 211.5 L172 218 L175 211 Z M185 211 L188 218 L191 211.5 Z" fill="#fff"/></g></g>
  <g class="mo mo-grin"><path d="M154 208 C166 215 194 215 206 208 C206 230 195 243 180 243 C165 243 154 230 154 208 Z" fill="${PAL.mouth}" stroke="${PAL.line}" stroke-width="3.2" stroke-linejoin="round"/>
    <path d="M166 236 C172 228 188 228 194 236 C189 241 185 243 180 243 C175 243 171 241 166 236 Z" fill="${PAL.tongue}"/>
    <path d="M160 210 L164 219 L169 212 Z M191 212 L196 219 L200 210 Z" fill="#fff"/></g>
  <g class="mo mo-hmm"><path d="M168 219 C174 213 180 219 186 216 C189 214 192 214 195 216" fill="none" stroke="${PAL.line}" stroke-width="3.6" stroke-linecap="round"/></g>
  <g class="mo mo-flat"><path d="M171 215 C177 219 183 219 189 215" fill="none" stroke="${PAL.line}" stroke-width="3.6" stroke-linecap="round"/></g>
  <g class="mo mo-whistle"><ellipse cx="180" cy="216" rx="8" ry="7" fill="${PAL.mouth}" stroke="${PAL.line}" stroke-width="3"/>
    <g class="whistle"><path d="M175 211 L197 213 L197 223 L175 221 Z" fill="#D9DEE5" stroke="${PAL.line}" stroke-width="2.8" stroke-linejoin="round"/>
      <path d="M195 208 H209 A16 16 0 1 1 193 224 Z" fill="${ACCENT.base}" stroke="${PAL.line}" stroke-width="3" stroke-linejoin="round"/>
      <circle cx="209" cy="224" r="6" fill="${ACCENT.deep}" stroke="${PAL.line}" stroke-width="2"/>
      <path d="M199 212 H207" stroke="${ACCENT.light}" stroke-width="2.4" stroke-linecap="round"/></g></g>`;

function fxBack() {
  const f = n => n.toFixed(1);
  const lines = Array.from({ length: 16 }, (_, i) => {
    const a = (i / 16) * Math.PI * 2;
    return `<path d="M${f(180 + Math.cos(a) * 152)} ${f(222 + Math.sin(a) * 152)} L${f(180 + Math.cos(a) * 178)} ${f(222 + Math.sin(a) * 178)}" style="--i:${i}"/>`;
  }).join('');
  return `<g class="fx fx-aura"><circle cx="180" cy="222" r="170" fill="url(#ID-aura)"/></g>
    <g class="fx fx-lines" stroke="${ACCENT.base}" stroke-width="5" stroke-linecap="round">${lines}</g>`;
}

function fxFront() {
  const star = 'M0 -11 L2.6 -2.6 L11 0 L2.6 2.6 L0 11 L-2.6 2.6 L-11 0 L-2.6 -2.6 Z';
  const sparks = [[40, 96, 1], [318, 112, .8], [42, 262, .7], [322, 238, 1], [262, 30, .6], [98, 30, .75]]
    .map(([x, y, s], i) => `<g transform="translate(${x} ${y}) scale(${s})"><path class="spark" d="${star}" style="--i:${i}"/></g>`).join('');
  const colors = [ACCENT.base, '#F5F5F5', '#FBBF24', '#38BDF8', ACCENT.hi, '#F87171'];
  const conf = Array.from({ length: 18 }, (_, i) => {
    const x = 28 + ((i * 97) % 300), w = 7 + (i % 3) * 2;
    return `<rect class="cf" x="${x}" y="-14" width="${w}" height="${w * 1.6}" rx="1.5" fill="${colors[i % colors.length]}" style="--i:${i};--x:${((i % 5) - 2) * 9}px"/>`;
  }).join('');
  return `<g class="fx fx-spark" fill="${ACCENT.hi}">${sparks}</g>
    <g class="fx fx-confetti">${conf}</g>
    <g transform="${HEAD_T}">
    <g class="fx fx-think"><circle cx="240" cy="78" r="5.5" fill="#F5F7F6" stroke="${PAL.line}" stroke-width="2.5"/>
      <circle cx="256" cy="58" r="9" fill="#F5F7F6" stroke="${PAL.line}" stroke-width="2.5"/>
      <path d="M266 44 C262 30 276 18 290 22 C298 10 320 12 324 26 C340 28 342 50 328 54 C326 66 306 68 298 60 C288 68 268 64 268 54 C258 52 258 44 266 44 Z" fill="#F5F7F6" stroke="${PAL.line}" stroke-width="2.5" stroke-linejoin="round"/>
      <circle class="dot" cx="284" cy="41" r="4" fill="${ACCENT.deep}" style="--i:0"/><circle class="dot" cx="298" cy="41" r="4" fill="${ACCENT.deep}" style="--i:1"/><circle class="dot" cx="312" cy="41" r="4" fill="${ACCENT.deep}" style="--i:2"/></g>
    <g class="fx fx-zzz" fill="${ACCENT.hi}" font-family="Manrope, Inter, system-ui, sans-serif" font-weight="800">
      <text x="262" y="78" font-size="18" style="--i:0">z</text><text x="280" y="56" font-size="24" style="--i:1">z</text><text x="302" y="32" font-size="30" style="--i:2">Z</text></g>
    <g class="fx fx-sound" fill="none" stroke="${ACCENT.base}" stroke-width="4" stroke-linecap="round">
      <path d="M244 206 Q254 220 246 236" style="--i:0"/><path d="M258 196 Q274 220 260 246" style="--i:1"/><path d="M272 186 Q294 220 274 256" style="--i:2"/></g></g>
    <g class="fx fx-wave" fill="none" stroke="${ACCENT.hi}" stroke-width="4" stroke-linecap="round">
      <path d="M314 160 Q326 176 316 192" style="--i:0"/><path d="M326 150 Q344 176 328 202" style="--i:1"/></g>`;
}

/** SVG-Markup der Figur. `mood`: Schlüssel aus MOODS. */
export function coachSVG({ mood = 'idle', label = 'Strivon, der muskulöse schwarze Panther – dein STRIVON-Coach' } = {}) {
  const id = `sv${++seq}`;
  const clips = new Map();
  const lit = makeLit(clips);
  const earL = `${lit(EAR, 'ear', PAL.sheen, 4, 3)}<path d="${EAR_IN}" fill="${PAL.inner}"/>`;
  const earR = `${lit(EAR, 'ear', PAL.rim, 4, 3)}<path d="${EAR_IN}" fill="${PAL.inner}"/>`;
  const armsFront = armSet(lit, FRONT_POSES, 'l') + armSet(lit, FRONT_POSES, 'r');
  const tail = lit(TAIL, 'tail', PAL.rim, -3, 3);
  const body = lit(BODY, 'body', PAL.rim, -4, 0);
  const head = lit(HEAD, 'head', PAL.rim, -5, 0);
  const svg = `<svg class="sv m-${MOODS[mood] ? mood : 'idle'}" viewBox="0 0 ${W} 400" role="img" aria-label="${label}">
  <defs>
    <linearGradient id="ID-fur" x1="0" y1="0" x2=".8" y2="1"><stop offset="0" stop-color="#2E3440"/><stop offset=".5" stop-color="${PAL.fur}"/><stop offset="1" stop-color="#101216"/></linearGradient>
    <linearGradient id="ID-band" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${ACCENT.hi}"/><stop offset="1" stop-color="${ACCENT.deep}"/></linearGradient>
    <radialGradient id="ID-iris" cx=".42" cy=".3" r=".8"><stop offset="0" stop-color="#D9FBE6"/><stop offset=".3" stop-color="${ACCENT.hi}"/><stop offset=".7" stop-color="${ACCENT.base}"/><stop offset="1" stop-color="#0B4F26"/></radialGradient>
    <radialGradient id="ID-glow"><stop offset=".45" stop-color="${ACCENT.base}" stop-opacity=".8"/><stop offset="1" stop-color="${ACCENT.base}" stop-opacity="0"/></radialGradient>
    <radialGradient id="ID-aura"><stop offset="0" stop-color="${ACCENT.base}" stop-opacity=".5"/><stop offset=".6" stop-color="${ACCENT.base}" stop-opacity=".16"/><stop offset="1" stop-color="${ACCENT.base}" stop-opacity="0"/></radialGradient>
    <clipPath id="ID-head"><path d="${HEAD}"/></clipPath>
    <clipPath id="ID-body"><path d="${BODY}"/></clipPath>
    <clipPath id="ID-el"><path d="M114 160 C113 141 127 129 144 130 C160 131 169 143 169 158 C169 175 157 187 141 187 C125 187 115 177 114 160 Z"/></clipPath>
    ${[...clips.values()].join('')}
    <clipPath id="ID-er"><path d="M246 160 C247 141 233 129 216 130 C200 131 191 143 191 158 C191 175 203 187 219 187 C235 187 245 177 246 160 Z"/></clipPath>
  </defs>
  <g class="fx-back">${fxBack()}</g>
  <ellipse class="sv-shadow" cx="180" cy="386" rx="92" ry="10"/>
  <g class="sv-all"><g class="sv-boop">
    <g class="sv-tail">${tail}</g>
    <g class="sv-body"><g class="sv-body-o">
      ${body}
      <g clip-path="url(#ID-body)">
        <path d="M84 346 C140 362 220 362 276 346 L276 400 L84 400 Z" fill="${PAL.shade}" opacity=".42"/>
        <path d="${smooth(LAT_SHADOW)}" fill="${PAL.shade}" opacity=".5"/>
        <path d="${smooth(PEC_SHADOW)}" fill="${PAL.shade}" opacity=".85"/>
        <path d="${smooth(PEC_SHADOW.map(mx))}" fill="${PAL.shade}" opacity=".85"/>
        <g fill="none" stroke="${PAL.shade}" stroke-width="4.2" stroke-linecap="round">
          ${MUSCLE_LINES.map(l => `<path d="${smooth(l, false)}"/><path d="${smooth(l.map(mx), false)}"/>`).join('')}</g>
        <g fill="none" stroke="${PAL.sheen}" stroke-width="3.6" stroke-linecap="round" opacity=".4">
          ${SHEEN_LINES.map(l => `<path d="${smooth(l, false)}"/>`).join('')}</g>
        <g fill="none" stroke="${PAL.rim}" stroke-width="3" stroke-linecap="round" opacity=".28">
          ${SHEEN_LINES.slice(0, 4).map(l => `<path d="${smooth(l.map(mx), false)}"/>`).join('')}</g>
      </g>
      <path d="M104 384 q2 -5 0 -9 M114 386 q2 -5 0 -9 M246 386 q-2 -5 0 -9 M256 384 q-2 -5 0 -9" fill="none" stroke="${PAL.sheen}" stroke-width="2.4" stroke-linecap="round" opacity=".4"/>
    </g></g>
    <g class="sv-head"><g class="sv-head-l"><g class="sv-head-o"><g transform="${HEAD_T}">
      <g class="ear ear-l">${earL}</g>
      <g class="ear ear-r">${mirror(earR)}</g>
      ${head}
      <g clip-path="url(#ID-head)">
        <path d="M56 204 C110 256 250 256 304 196 L304 262 L56 262 Z" fill="${PAL.shade}" opacity=".5"/>
        ${lightLine('M92 150 C96 112 126 84 168 78', PAL.sheen, 7, .26)}
        <path d="${BAND}" fill="url(#ID-band)" stroke="${PAL.line}" stroke-width="3"/>
        <path d="M60 111.5 Q180 62 300 111.5" fill="none" stroke="${ACCENT.light}" stroke-width="2.4" opacity=".7"/>
      </g>
      <g class="band-tails"><path d="M266 104 C286 94 304 100 322 86 C320 106 300 116 272 113 Z" fill="${ACCENT.base}" stroke="${PAL.line}" stroke-width="3" stroke-linejoin="round"/>
        <path d="M266 113 C284 120 298 134 314 132 C304 146 284 140 266 122 Z" fill="${ACCENT.deep}" stroke="${PAL.line}" stroke-width="3" stroke-linejoin="round"/>
        <ellipse cx="266" cy="110" rx="9" ry="11" fill="${ACCENT.hi}" stroke="${PAL.line}" stroke-width="3"/></g>
      <path d="M180 186 C197 181 215 188 219 202 C223 218 208 229 194 228 C189 228 184 226 180 222 C176 226 171 228 166 228 C152 229 137 218 141 202 C145 188 163 181 180 186 Z" fill="${PAL.muzzle}"/>
      <path d="M165 189 C171 184 189 184 195 189 C197 194 189 202 180 205 C171 202 163 194 165 189 Z" fill="${PAL.nose}"/>
      <ellipse cx="174" cy="190" rx="5.5" ry="2.2" fill="#fff" opacity=".4"/>
      <path d="M180 205 V211" stroke="${PAL.line}" stroke-width="3.2" stroke-linecap="round"/>
      <ellipse class="blush" cx="112" cy="198" rx="13" ry="7" fill="${PAL.blush}" opacity=".26"/>
      <ellipse class="blush blush-r" cx="248" cy="198" rx="13" ry="7" fill="${PAL.blush}" opacity=".26"/>
      <g class="eyes">${eye('l')}${eye('r')}</g>
      <g class="eyes-happy" fill="none" stroke="${PAL.line}" stroke-width="6.5" stroke-linecap="round">
        <path d="M122 166 Q141 140 160 166"/><path d="M200 166 Q219 140 238 166"/></g>
      <g class="eyes-sleep" fill="none" stroke="${PAL.sheen}" stroke-width="5.5" stroke-linecap="round">
        <path d="M120 160 Q141 176 162 160"/><path d="M198 160 Q219 176 240 160"/></g>
      <g class="brows" fill="${PAL.brow}"><path class="brow brow-l" d="${BROW_L}"/><g class="brow brow-r">${mirror(`<path d="${BROW_L}"/>`)}</g></g>
      <g class="mouth">${MOUTHS}</g>
    </g></g></g></g>
    <g class="arms-front">${armsFront}</g>
  </g></g>
  <g class="fx-front">${fxFront()}</g>
</svg>`;
  return svg.replace(/ID-/g, `${id}-`);
}

// ------------------------------------------------------------------ Steuerung
const live = new Set();
let px = null, py = null, raf = 0;
// Weniger Bewegung: System-Einstellung ODER die App-Einstellung (html.reduce-motion).
const reduced = () => (typeof document !== 'undefined' && document.documentElement.classList.contains('reduce-motion'))
  || (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);
const clamp = (v, a = -1, b = 1) => Math.max(a, Math.min(b, v));

function updateLook() {
  raf = 0;
  for (const c of live) {
    if (!c.visible || !c.follow || !c.el) continue;
    if (px == null) { c.el.style.setProperty('--lx', 0); c.el.style.setProperty('--ly', 0); continue; }
    const r = c.el.getBoundingClientRect();
    const lx = clamp((px - (r.left + r.width / 2)) / Math.max(220, innerWidth * 0.42));
    const ly = clamp((py - (r.top + r.height * 0.4)) / Math.max(200, innerHeight * 0.42));
    c.el.style.setProperty('--lx', lx.toFixed(3));
    c.el.style.setProperty('--ly', ly.toFixed(3));
  }
}
const queueLook = () => { if (!raf) raf = requestAnimationFrame(updateLook); };
let listening = false;
function listen() {
  if (listening || typeof window === 'undefined') return;
  listening = true;
  addEventListener('pointermove', e => { px = e.clientX; py = e.clientY; queueLook(); }, { passive: true });
  document.documentElement.addEventListener('pointerleave', () => { px = py = null; queueLook(); });
  addEventListener('blur', () => { px = py = null; queueLook(); });
}
const seen = typeof IntersectionObserver === 'function'
  ? new IntersectionObserver(es => { for (const e of es) { const c = e.target.__coach; if (c) { c.visible = e.isIntersecting; e.target.classList.toggle('sv-off', !e.isIntersecting); } } })
  : null;

/**
 * Hängt Strivon in `host` ein und gibt eine Steuerung zurück.
 * opts: mood, follow (Blick folgt dem Zeiger, Standard an), boop (reagiert auf Antippen), onBoop, label
 */
export function mountCoach(host, opts = {}) {
  listen();
  const st = { mood: MOODS[opts.mood] ? opts.mood : 'idle', prev: null, timers: new Set() };
  const c = { visible: true, follow: opts.follow !== false, el: null };

  host.innerHTML = coachSVG({ mood: st.mood, label: opts.label });
  c.el = host.querySelector('svg.sv');
  c.el.__coach = c;
  seen?.observe(c.el);

  function later(fn, ms) { const t = setTimeout(() => { st.timers.delete(t); fn(); }, ms); st.timers.add(t); return t; }
  function blinkOnce() { c.el.classList.add('blink'); later(() => c.el.classList.remove('blink'), 130); }
  (function loopBlink() {
    later(() => {
      if (c.visible && st.mood !== 'schlaeft' && !reduced()) { blinkOnce(); if (Math.random() < 0.22) later(blinkOnce, 260); }
      loopBlink();
    }, 2200 + Math.random() * 3400);
  })();
  (function loopTwitch() {
    later(() => {
      if (c.visible && !reduced()) {
        const cls = Math.random() < 0.5 ? 'twitch-l' : 'twitch-r';
        c.el.classList.add(cls); later(() => c.el.classList.remove(cls), 180);
      }
      loopTwitch();
    }, 4500 + Math.random() * 6500);
  })();

  function boop() {
    c.el.classList.remove('boop'); void c.el.getBoundingClientRect(); c.el.classList.add('boop');
    later(() => c.el.classList.remove('boop'), 420);
    opts.onBoop?.(api);
  }
  if (opts.boop !== false) c.el.addEventListener('pointerdown', boop);

  const api = {
    el: c.el,
    get mood() { return st.mood; },
    setMood(m) {
      if (!MOODS[m] || m === st.mood) return api;
      c.el.classList.replace(`m-${st.mood}`, `m-${m}`);
      st.mood = m; return api;
    },
    /** Mund bewegen, solange Text erscheint oder vorgelesen wird; danach zurück zur vorigen Stimmung. */
    talk(on) {
      if (on) { if (st.mood !== 'spricht') st.prev = st.mood; api.setMood('spricht'); }
      else if (st.mood === 'spricht') api.setMood(st.prev && !['spricht', 'denkt'].includes(st.prev) ? st.prev : 'idle');
      return api;
    },
    /** Stimmung für eine Weile, dann zurück zu `back` (Standard: die bisherige). */
    flash(m, ms = 1800, back = st.mood === m ? 'idle' : st.mood) {
      api.setMood(m);
      later(() => { if (st.mood === m) api.setMood(back); }, ms); return api;
    },
    boop,
    destroy() { st.timers.forEach(clearTimeout); seen?.unobserve(c.el); live.delete(c); host.innerHTML = ''; }
  };
  live.add(c);
  queueLook();
  return api;
}
