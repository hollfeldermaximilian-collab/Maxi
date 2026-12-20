/*
 * Interaktiver 360°-Übungs-Viewer mit realistischem Körpermodell.
 * Körper: MakeHuman-Basismesh (CC0), gehäutet auf ein Treiber-Skelett, siehe human.js und
 * tools/build_human.py. three.js r149 wird beim ersten createViewer()-Aufruf nachgeladen
 * (CDN mit SRI, Rückfall ./vendor/three.min.js). Schlägt WebGL oder das Körper-Asset fehl,
 * zeigt der Viewer einen Text-Hinweis (kein Wurf).
 *
 * API: const v = await createViewer(el, { reducedMotion, progress });
 *      progress: optional ein Ladebalken aus loader.js (z. B. schon beim Nachladen des Moduls gestartet) –
 *      sonst legt der Viewer selbst einen an. Echte Schritte: three.js → Körpermodell (Bytes) → WebGL →
 *      erstes Bild nach v.load(); erst dann (Balken ganz grün) werden Figur, Legende und Steuerung sichtbar.
 *      v.load(variant); v.play(); v.pause(); v.setSpeed(x); v.seek(t);
 *      v.setView('front'|'side'|'back'|'reset'); v.on('pin'|'time', cb); v.off(ev, cb); v.dispose();
 */

const CSS_ID = 'v3d-viewer-css';
const DEG = Math.PI / 180;
// Farben kommen aus den CSS-Variablen der App (--ink, --surface, --accent …, siehe css/app.css); Standard ist dunkel,
// :root[data-theme=light] schaltet auf hell. Die Rückfallwerte gelten nur ohne app.css (z. B. viewer-test.html).
const LEGEND_SEC = '#5EEAD4'; // Sekundär-Farbe der Muskeln (wie HUMAN_COLORS.secondary)
const SPEEDS = [0.25, 0.5, 1, 2];
const VIEW_ANGLES = { front: [0, 6], side: [90, 6], back: [180, 6] };
// Segmentlängen des Treiber-Skeletts (m) – werden beim Laden aus dem Körper-Asset übernommen
const DIM = { upper: 0.29, fore: 0.26, grip: 0.075, thigh: 0.44, shin: 0.41 };
const RIG = { torso: 0.44, leg: 0.91, gh: [0.19, 0.21], palm: 0.062 }; // Becken→Schultergelenk, Knöchel→Becken, Schulter im Brustrahmen, Handflächenmitte
// Bühne je Thema. 'light' = heller Studio-Look (bisherige Werte, unverändert); 'dark' = Standard der App:
// dunkle Studio-Kuppel, kräftigeres Gegenlicht (Silhouette und dunkle Kleidung heben sich ab), heller Bodenfleck für Schatten.
// Boden: ruhiger, geditherter Lichtkegel + weiche Kontaktschatten (recv) statt harter Schattenwürfe, die als Flecken
// auf dem Boden lagen (z. B. Hanteln über dem Kopf). blob = sehr leichter Umgebungsschatten unter der Figur.
const SCENE_THEME = {
  light: {
    env: ['#ffffff', '#e9efeb', '#8f9a94', 3], envI: 0.75, hemi: ['#ffffff', '#cfd8d3', 0.2],
    key: ['#fff6ec', 0.9], rim: ['#f1fff7', 0.75], fill: ['#ffffff', 0.22], sun: 0.3,
    floor: ['#ffffff', 1], recv: ['#14211a', 0.5], blob: ['#30403a', 0.08], mats: {},
  },
  dark: {
    env: ['#8a8f8c', '#2c2f2d', '#0c0d0c', 3], envI: 0.8, hemi: ['#ffffff', '#1d201e', 0.3],
    key: ['#fff3e6', 1.0], rim: ['#e9fff1', 1.7], fill: ['#ffffff', 0.26], sun: 0.3,
    floor: ['#262928', 1], recv: ['#000000', 0.8], blob: ['#000000', 0.22],
    mats: { plate: '#2b302e', pad: '#323836', iron: '#363c3a', cable: '#3a403d' },
  },
};
const PIN_ANCHORS = ['head', 'neck', 'chest', 'upper_back', 'lower_back', 'pelvis', 'shoulder', 'elbow', 'wrist', 'hand', 'knee', 'ankle', 'foot', 'implement', 'bench'];

import { loadVendor } from './platform.js';
import { loadingBar } from './loader.js';
import { loadHumanAsset, createHuman, MUSCLE_DE, HUMAN_COLORS, rgbLinear, currentTheme, onThemeChange } from './human.js';

let T = null; // THREE (global UMD), gesetzt nach dem Nachladen
let uid = 0;

function loadThree() {
  // three.js r149: per CDN mit Integritätsprüfung, lokal (./vendor) als Rückfall – siehe platform.js
  return loadVendor('three');
}

const CSS = `
.v3d-root{--v3-ink:var(--ink,#F5F5F5);--v3-ink2:var(--ink2,#B8B8B8);--v3-surface:var(--surface,#121212);--v3-raised:var(--raised,#1B1B1B);--v3-line:var(--line,#262626);--v3-accent:var(--accent,#22C55E);--v3-accent-ink:var(--accent-ink,#04140A);--v3-accent2:var(--accent-hover,#16A34A);
--v3-stage:linear-gradient(180deg,#161616 0%,#111111 55%,#0B0B0B 100%);--v3-page:#121212;--v3-glass:rgba(20,20,20,.84);--v3-card:rgba(27,27,27,.96);--v3-hover:#242424;--v3-hoverline:#3D3D3D;--v3-hover2:#1B1B1B;--v3-cur:rgba(34,197,94,.12);--v3-thumb:#F5F5F5;--v3-pinedge:#F5F5F5;--v3-pinring:rgba(34,197,94,.24);
--v3-sh:0 1px 2px rgba(0,0,0,.5),0 8px 24px rgba(0,0,0,.35);--v3-sh-s:0 1px 2px rgba(0,0,0,.45);--v3-sh-l:0 2px 10px rgba(0,0,0,.35);--v3-sh-card:0 10px 30px rgba(0,0,0,.55);--v3-sh-pin:0 2px 8px rgba(0,0,0,.55);--v3-ring-act:rgba(245,245,245,.18)}
:root[data-theme=light] .v3d-root{--v3-ink:var(--ink,#0F1A14);--v3-ink2:var(--ink2,#4A5A51);--v3-surface:var(--surface,#FFFFFF);--v3-raised:var(--raised,#EEF3F0);--v3-line:var(--line,#E3E9E5);--v3-accent:var(--accent,#15803D);--v3-accent-ink:var(--accent-ink,#FFFFFF);--v3-accent2:var(--accent-hover,#166534);
--v3-stage:linear-gradient(180deg,#FFFFFF 0%,#F7FAF8 52%,#EEF3F0 100%);--v3-page:#F5F7F6;--v3-glass:rgba(255,255,255,.82);--v3-card:rgba(255,255,255,.95);--v3-hover:#E6EEE9;--v3-hoverline:#C9D4CD;--v3-hover2:#F5F7F6;--v3-cur:#F0FBF4;--v3-thumb:#FFFFFF;--v3-pinedge:#FFFFFF;--v3-pinring:rgba(22,163,74,.18);
--v3-sh:0 1px 2px rgba(15,26,20,.04),0 8px 24px rgba(15,26,20,.06);--v3-sh-s:0 1px 2px rgba(15,26,20,.04);--v3-sh-l:0 2px 10px rgba(15,26,20,.06);--v3-sh-card:0 10px 30px rgba(15,26,20,.14);--v3-sh-pin:0 2px 8px rgba(15,26,20,.25);--v3-ring-act:rgba(15,26,20,.16)}
.v3d-root{position:relative;display:flex;flex-direction:column;gap:10px;color:var(--v3-ink);font:inherit;outline:none;-webkit-tap-highlight-color:transparent}
.v3d-root:focus-visible .v3d-stage{box-shadow:0 0 0 2px var(--v3-accent)}
.v3d-stage{position:relative;width:100%;aspect-ratio:4/5;max-height:72vh;min-height:300px;border-radius:20px;overflow:hidden;background:var(--v3-stage);isolation:isolate;border:1px solid var(--v3-line);box-shadow:var(--v3-sh)}
.v3d-canvas{position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:none;cursor:grab;outline:none}
.v3d-canvas.v3d-drag{cursor:grabbing}
.v3d-pins{position:absolute;inset:0;pointer-events:none;overflow:hidden}
.v3d-pin{position:absolute;left:0;top:0;width:44px;height:44px;margin:-22px 0 0 -22px;display:grid;place-items:center;border:0;padding:0;background:transparent;pointer-events:auto;cursor:pointer;transition:opacity .25s ease;will-change:transform;color:inherit;font:inherit}
.v3d-pin>span{width:24px;height:24px;border-radius:50%;background:var(--v3-accent);color:var(--v3-accent-ink);font-size:12px;font-weight:700;line-height:1;display:grid;place-items:center;border:2px solid var(--v3-pinedge);box-shadow:0 0 0 4px var(--v3-pinring),var(--v3-sh-pin);transition:transform .15s ease,background .15s}
.v3d-pin[hidden]{display:none}
.v3d-pin:hover>span{transform:scale(1.12)}
.v3d-pin.v3d-behind{opacity:.38}
.v3d-pin.v3d-active>span{background:var(--v3-ink);color:var(--v3-surface);box-shadow:0 0 0 4px var(--v3-ring-act),var(--v3-sh-pin)}
.v3d-pin:focus-visible{outline:none}
.v3d-pin:focus-visible>span{outline:2px solid var(--v3-ink);outline-offset:3px}
.v3d-legend{position:absolute;left:10px;top:10px;display:flex;flex-direction:column;gap:3px;padding:7px 10px;border-radius:12px;background:var(--v3-glass);-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px);border:1px solid var(--v3-line);font-size:11px;line-height:1.3;color:var(--v3-ink2);pointer-events:none;max-width:62%;box-shadow:var(--v3-sh-l)}
.v3d-legend .v3d-lrow{display:flex;gap:10px;align-items:center;color:var(--v3-ink);font-weight:600}
.v3d-legend i{display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:5px;vertical-align:-1px}
.v3d-legend small{font-size:10px;color:var(--v3-ink2)}
.v3d-caption{position:absolute;left:10px;right:10px;bottom:8px;text-align:right;font-size:10px;letter-spacing:.01em;color:var(--v3-ink2);pointer-events:none}
.v3d-card{position:absolute;left:10px;right:10px;bottom:28px;display:flex;gap:10px;align-items:flex-start;padding:10px 6px 10px 12px;border-radius:14px;background:var(--v3-card);-webkit-backdrop-filter:blur(14px);backdrop-filter:blur(14px);border:1px solid var(--v3-line);box-shadow:var(--v3-sh-card);font-size:14px;line-height:1.4;color:var(--v3-ink)}
.v3d-card[hidden]{display:none}
.v3d-card .v3d-num{flex:0 0 auto;width:22px;height:22px;border-radius:50%;background:var(--v3-accent);color:var(--v3-accent-ink);font-size:12px;font-weight:700;display:grid;place-items:center;margin-top:1px}
.v3d-card p{margin:0;flex:1 1 auto;padding-top:2px}
.v3d-card .v3d-x{flex:0 0 auto;width:44px;height:44px;margin:-8px 0 -8px 0;border:0;border-radius:999px;background:transparent;color:var(--v3-ink2);font-size:20px;cursor:pointer}
.v3d-card .v3d-x:focus-visible{outline:2px solid var(--v3-accent);outline-offset:-4px}
.v3d-fallback{position:absolute;inset:0;display:grid;place-items:center;text-align:center;padding:24px;color:var(--v3-ink2);font-size:15px;background:var(--v3-page)}
.v3d-fallback[hidden]{display:none}
/* Bis der Ladebalken ganz grün ist: Figur und Bedienung unsichtbar (bleiben bedienbar, kein Layout-Sprung) */
.v3d-wait .v3d-canvas,.v3d-wait .v3d-legend,.v3d-wait .v3d-pins,.v3d-wait .v3d-caption,.v3d-wait .v3d-card,.v3d-wait .v3d-bar,.v3d-wait .v3d-pinwrap{opacity:0}
.v3d-canvas,.v3d-legend,.v3d-caption,.v3d-bar{transition:opacity .2s ease}
.v3d-bar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding:8px;border-radius:30px;background:var(--v3-surface);border:1px solid var(--v3-line);box-shadow:var(--v3-sh-s)}
.v3d-bar[hidden]{display:none}
.v3d-row{display:flex;gap:8px;align-items:center;flex:1 1 100%;min-width:0}
.v3d-row.v3d-row2{flex-wrap:wrap;justify-content:space-between}
.v3d-btn{min-width:44px;min-height:44px;padding:0 13px;border-radius:999px;border:1px solid var(--v3-line);background:var(--v3-raised);color:var(--v3-ink);font:inherit;font-size:13px;font-weight:600;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:6px;transition:background .15s,border-color .15s}
.v3d-btn:hover{border-color:var(--v3-hoverline);background:var(--v3-hover)}
.v3d-btn[aria-pressed="true"]{background:var(--v3-accent);color:var(--v3-accent-ink);border-color:var(--v3-accent)}
.v3d-btn:focus-visible,.v3d-range:focus-visible,.v3d-pinitem:focus-visible{outline:2px solid var(--v3-accent);outline-offset:2px}
.v3d-btn svg{width:18px;height:18px;fill:currentColor}
.v3d-play{width:48px;border-radius:50%;padding:0;background:var(--v3-accent);color:var(--v3-accent-ink);border-color:var(--v3-accent)}
.v3d-play:hover{background:var(--v3-accent2);border-color:var(--v3-accent2)}
.v3d-range{flex:1 1 120px;min-width:80px;height:44px;margin:0;background:transparent;accent-color:var(--v3-accent);cursor:pointer;-webkit-appearance:none;appearance:none}
.v3d-range::-webkit-slider-runnable-track{height:6px;border-radius:3px;background:linear-gradient(90deg,var(--v3-accent) var(--v3d-p,0%),var(--v3-line) var(--v3d-p,0%))}
.v3d-range::-webkit-slider-thumb{-webkit-appearance:none;width:20px;height:20px;margin-top:-7px;border-radius:50%;background:var(--v3-thumb);border:2px solid var(--v3-accent);box-shadow:var(--v3-sh-pin)}
.v3d-range::-moz-range-track{height:6px;border-radius:3px;background:var(--v3-line)}
.v3d-range::-moz-range-progress{height:6px;border-radius:3px;background:var(--v3-accent)}
.v3d-range::-moz-range-thumb{width:18px;height:18px;border-radius:50%;background:var(--v3-thumb);border:2px solid var(--v3-accent)}
.v3d-phase{flex:0 0 auto;min-width:96px;text-align:right;font-size:13px;font-weight:600;color:var(--v3-ink2);font-variant-numeric:tabular-nums}
.v3d-phase b{color:var(--v3-ink);font-weight:600}
.v3d-group{display:flex;gap:4px;flex-wrap:wrap}
.v3d-group .v3d-btn{padding:0 9px;font-size:12.5px}
.v3d-pinwrap{display:flex;flex-direction:column;gap:6px}
.v3d-pinwrap[hidden]{display:none}
.v3d-pintitle{margin:0;font-size:12px;font-weight:600;letter-spacing:.04em;text-transform:uppercase;color:var(--v3-ink2)}
.v3d-pinlist{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:6px}
.v3d-pinitem{width:100%;min-height:44px;display:flex;gap:10px;align-items:center;text-align:left;padding:8px 12px;border-radius:12px;border:1px solid var(--v3-line);background:var(--v3-surface);color:var(--v3-ink);font:inherit;font-size:14px;line-height:1.35;cursor:pointer}
.v3d-pinitem:hover{border-color:var(--v3-hoverline);background:var(--v3-hover2)}
.v3d-pinitem[aria-current="true"]{border-color:var(--v3-accent);background:var(--v3-cur)}
.v3d-pinitem .v3d-num{flex:0 0 auto;width:22px;height:22px;border-radius:50%;background:var(--v3-accent);color:var(--v3-accent-ink);font-size:12px;font-weight:700;display:grid;place-items:center}
.v3d-sr{position:absolute!important;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0}
@media (prefers-reduced-motion:reduce){.v3d-pin,.v3d-pin>span,.v3d-btn{transition:none}}
`;

function injectCss() {
  if (document.getElementById(CSS_ID)) return;
  const st = document.createElement('style');
  st.id = CSS_ID;
  st.textContent = CSS;
  document.head.appendChild(st);
}

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const ease = (x) => 0.5 - 0.5 * Math.cos(Math.PI * clamp(x, 0, 1));

function phaseOf(t, isStatic) {
  if (isStatic) return 'Halten';
  if (t < 0.03 || t > 0.97) return 'Start';
  if (Math.abs(t - 0.5) < 0.03) return 'Endposition';
  return t < 0.5 ? 'Konzentrisch' : 'Exzentrisch';
}

/* ------------------------------------------------------------------ *
 * Posen-Bausteine
 * Arm FK:  { sh:[ebene, elevation, rotation], el: Ellbogenbeugung, pr: Pronation }
 *          ebene 0 = seitlich (Abduktion), 90 = nach vorn (Flexion); el in Grad.
 * Arm IK:  { ik:[x,y,z], f:'c'|'w'|'p', pole:[x,y,z], pf, pr }  – Zielpunkt = Griffpunkt.
 * Bein FK: { hip:[flex, abd, rot], kn, an }   Bein IK: { ik, f, pole, pf, fp(Fußneigung), fy }
 * x-Werte sind seitenrelativ (+ = nach außen). Koordinaten in Metern, Figur blickt nach +Z.
 * ------------------------------------------------------------------ */
const fa = (pl, el, rot, elb, pr = 90, wr) => ({ sh: [pl, el, rot], el: elb, pr, wr });
const ia = (x, y, z, f = 'c', pole = [0.4, -0.4, -1], pr = 90, pf) => ({ ik: [x, y, z], f, pole, pr, pf });
const il = (x, y, z, o = {}) => ({ ik: [x, y, z], f: 'w', pole: [0.15, 0, 1], ...o });
const fl = (flex, abd, kn, an = 0, o = {}) => ({ hip: [flex, abd, 0], kn, an, ...o });
// flache Hand (Handfläche am Boden); w = Anteil 0…1, damit Übergänge weich interpoliert werden
const flat = (A, w = 1) => ({ ...A, flat: w });

const HANG = fa(10, 9, 0, 8, 90);
const BACKBAR = ia(0.34, 0.27, -0.13, 'c', [0.2, -1, -0.4], 180);
const GOBLET = ia(0.06, 0.12, 0.23, 'c', [0.5, -1, 0.2], 90);
const STANCE = (w = 0.12, z = 0.02, o = {}) => il(w, 0.075, z, { pole: [0.25, 0, 1], ...o });
const BENCH_LEG = il(0.27, 0.075, 0.82, { pole: [0.35, 0, 1] });
const MACH_HANDS = ia(0.27, -0.28, 0.07, 'c', [1, 0, -0.4], 90);
const LOWER = {
  seated: { root: [0, 0.565, 0], leg: fl(88, 5, 88, 0) },
  kneeling: { root: [0, 0.565, 0], leg: fl(0, 4, 90, -85) },
};
const DEFAULT_POSE = {
  root: [0, 0.965, 0], rot: [0, 0, 0], spine: [0, 0, 0], chest: [0, 0, 0], neck: [0, 0, 0], head: [0, 0, 0],
  clav: [0, 0], arm: HANG, leg: STANCE(0.11, 0.02),
};

// Zyklus-Helfer: Schlüsselposen A,B → [A, B, gespiegelt(A), gespiegelt(B)]
function mirrorPose(p) {
  const o = { ...p };
  o.armL = p.armR; o.armR = p.armL; o.legL = p.legR; o.legR = p.legL;
  for (const k of ['spine', 'chest', 'neck']) if (p[k]) o[k] = [p[k][0], -p[k][1], -p[k][2]];
  if (p.rot) o.rot = [p.rot[0], -p.rot[1], -p.rot[2]];
  return o;
}
const cycle = (a, b) => [a, b, mirrorPose(a), mirrorPose(b)];

function bikeKeys() {
  const keys = [];
  const c = [0.30, 0.20], r = 0.17, n = 8;
  const at = (k) => { const a = (k / n) * Math.PI * 2; return [c[0] + r * Math.cos(a) + 0.075, c[1] + r * Math.sin(a), -6 + 14 * Math.sin(a)]; };
  for (let k = 0; k < n; k++) {
    const L = at(k), R = at(k + n / 2);
    keys.push({
      legL: il(0.12, L[0], L[1], { pole: [0.15, 0, 1], fp: L[2] }),
      legR: il(0.12, R[0], R[1], { pole: [0.15, 0, 1], fp: R[2] }),
      root: [0, 0.985 + 0.006 * Math.sin((k / n) * Math.PI * 4), -0.28],
    });
  }
  return keys;
}

/* ------------------------------------------------------------------ *
 * Clip-Tabelle. keys[0] = Beginn der konzentrischen Phase (gedehnt),
 * keys[last] = Endposition (kontrahiert). Ablauf: 0→0,5 konzentrisch, 0,5→1 exzentrisch.
 * ------------------------------------------------------------------ */
const CLIPS = {
  /* ---------- Push ---------- */
  bench_press: {
    base: 'bench', benchDef: 0, view: [62, 20], imp: 'barbell', grip: true,
    all: { leg: BENCH_LEG },
    keys: [
      { arm: ia(0.30, 0.05, 0.17, 'c', [0.7, -0.3, -0.8], 180) },
      { arm: ia(0.28, 0.07, 0.40, 'c', [0.8, -0.3, -0.6], 180) },
      { arm: ia(0.25, 0.10, 0.62, 'c', [0.8, -0.3, -0.6], 180) },
    ],
  },
  push_up: {
    view: [62, 16], fix: ['mat'], imp: 'bodyweight',
    all: { leg: il(0.09, 0.115, -0.80, { pole: [0, 0, 1], fp: -78 }), arm: flat(ia(0.25, 0.035, 0.50, 'w', [0.5, -0.5, -0.7], 90)) },
    keys: [
      { line: [[0.115, -0.80], [0.26, 0.54]] },
      { line: [[0.115, -0.80], [0.46, 0.52]] },
      { line: [[0.115, -0.80], [0.655, 0.50]] },
    ],
  },
  dip: {
    view: [55, 8], fix: ['dip_bars'], imp: 'bodyweight',
    all: { arm: ia(0.27, 1.25, 0.02, 'w', [0.2, -0.2, -1], 90), leg: fl(25, 0, 80, -20) },
    keys: [
      { root: [0, 1.06, 0.06], rot: [20, 0, 0] },
      { root: [0, 1.21, 0.03], rot: [14, 0, 0] },
      { root: [0, 1.355, 0.0], rot: [8, 0, 0] },
    ],
  },
  fly: {
    base: 'bench', benchDef: 0, view: [30, 22], imp: 'dumbbell',
    all: { leg: BENCH_LEG },
    keys: [
      { arm: fa(5, 88, 0, 25, 0) },
      { arm: fa(45, 90, -45, 22, 0) },
      { arm: fa(88, 90, -90, 15, 0) },
    ],
  },
  cable_fly: {
    upper: true, view: [30, 10], imp: 'cable', cable: { at: [1.0, 1.95, -0.2], both: true },
    all: { rot: [10, 0, 0], legL: STANCE(0.12, 0.16), legR: STANCE(0.12, -0.14) },
    keys: [
      { arm: fa(8, 98, 0, 22, 0) },
      { arm: fa(45, 92, -45, 20, 0) },
      { arm: fa(84, 82, -85, 16, 0) },
    ],
  },
  overhead_press: {
    upper: true, view: [35, 8], imp: 'barbell', grip: true,
    keys: [
      { arm: ia(0.25, 0.26, 0.16, 'c', [0.6, -1, 0.15], 180) },
      { arm: ia(0.24, 0.55, 0.17, 'c', [0.9, -0.6, 0], 180), neck: [-10, 0, 0] },
      { arm: ia(0.21, 0.82, 0.03, 'c', [1, -0.2, -0.1], 180) },
    ],
  },
  lateral_raise: {
    upper: true, view: [20, 8], imp: 'dumbbell',
    keys: [{ arm: fa(15, 10, 0, 12, 90) }, { arm: fa(18, 50, 0, 14, 90) }, { arm: fa(20, 88, 0, 15, 90) }],
  },
  front_raise: {
    upper: true, view: [60, 8], imp: 'dumbbell', grip: true, gripDef: 'pronated',
    keys: [{ arm: fa(80, 8, 0, 8, 180) }, { arm: fa(85, 50, 0, 8, 180) }, { arm: fa(88, 90, 0, 8, 180) }],
  },
  reverse_fly: {
    view: [30, 14], imp: 'dumbbell',
    all: { root: [0, 0.86, -0.12], rot: [58, 0, 0], spine: [4, 0, 0], neck: [-18, 0, 0], leg: STANCE(0.13, 0.04) },
    keys: [{ arm: fa(90, 60, -90, 15, 0) }, { arm: fa(45, 78, -45, 15, 0) }, { arm: fa(2, 90, 0, 15, 0) }],
  },
  face_pull: {
    upper: true, view: [40, 8], imp: 'cable', cable: { at: [0, 1.62, 1.3] }, twoHand: 'rope',
    all: { rot: [-5, 0, 0] },
    keys: [
      { arm: ia(0.09, 0.30, 0.56, 'c', [1, -0.3, -0.2], 90) },
      { arm: ia(0.16, 0.36, 0.32, 'c', [1, 0.1, -0.4], 90) },
      { arm: ia(0.22, 0.42, 0.07, 'c', [1, 0.4, -0.6], 90) },
    ],
  },
  shrug: {
    upper: true, view: [25, 6], imp: 'dumbbell',
    armsBy: { barbell: { arm: fa(55, 12, 0, 3, 180) }, trap_bar: { arm: fa(0, 9, 0, 3, 90) }, default: { arm: fa(0, 9, 0, 3, 90) } },
    keys: [{ clav: [0, 0] }, { clav: [7, 0] }, { clav: [15, -2] }],
  },
  /* ---------- Pull ---------- */
  pull_up: {
    view: [28, 4], fix: ['pullup_bar'], imp: 'bodyweight', grip: true,
    all: { arm: ia(0.30, 2.27, 0.0, 'w', [0.9, -1, 0.1], 180), leg: fl(14, 0, 55, -25) },
    keys: [
      { root: [0, 1.16, 0.02], rot: [0, 0, 0] },
      { root: [0, 1.42, -0.06], rot: [-6, 0, 0], neck: [-8, 0, 0] },
      { root: [0, 1.665, -0.13], rot: [-10, 0, 0], neck: [-14, 0, 0] },
    ],
  },
  lat_pulldown: {
    view: [35, 8], imp: 'cable', cable: { at: [0, 2.35, 0.12] }, twoHand: 'bar', grip: true, fix: ['seat', 'thighpad'],
    all: { root: LOWER.seated.root, leg: LOWER.seated.leg },
    keys: [
      { rot: [-4, 0, 0], arm: ia(0.34, 0.80, 0.10, 'c', [0.9, -0.8, 0.1], 180) },
      { rot: [-8, 0, 0], arm: ia(0.33, 0.55, 0.16, 'c', [0.9, -0.8, 0], 180) },
      { rot: [-12, 0, 0], arm: ia(0.30, 0.27, 0.17, 'c', [0.7, -1, -0.2], 180) },
    ],
  },
  row_bent: {
    view: [60, 12], imp: 'barbell', grip: true,
    all: { root: [0, 0.88, -0.12], rot: [48, 0, 0], spine: [3, 0, 0], neck: [-16, 0, 0], leg: STANCE(0.13, 0.04) },
    keys: [
      { arm: ia(0.22, -0.18, 0.49, 'c', [0.4, 0.2, -1], 180) },
      { arm: ia(0.22, -0.12, 0.33, 'c', [0.4, 0, -1], 180) },
      { arm: ia(0.22, -0.05, 0.16, 'c', [0.3, -0.2, -1], 180) },
    ],
  },
  row_seated: {
    view: [62, 12], imp: 'cable', cable: { at: [0, 0.42, 1.6] }, twoHand: 'vhandle', fix: ['seat', 'footplate'],
    all: { root: [0, 0.37, -0.02], leg: il(0.13, 0.30, 0.80, { pole: [0.25, 0.1, 1], fp: 55 }) },
    keys: [
      { rot: [14, 0, 0], arm: ia(0.06, 0.06, 0.58, 'c', [0.5, -0.4, -1], 90) },
      { rot: [3, 0, 0], arm: ia(0.08, 0.02, 0.36, 'c', [0.4, -0.3, -1], 90) },
      { rot: [-6, 0, 0], arm: ia(0.09, -0.02, 0.14, 'c', [0.3, -0.2, -1], 90) },
    ],
  },
  inverted_row: {
    view: [62, 14], fix: ['low_bar'], imp: 'bodyweight', grip: true,
    all: { leg: il(0.10, 0.09, 0.95, { pole: [0.1, 0, 1], fp: 75 }), arm: ia(0.30, 1.02, -0.42, 'w', [0.5, -0.3, -1], 180) },
    keys: [
      { line: [[0.09, 0.95], [0.40, -0.44]] },
      { line: [[0.09, 0.95], [0.60, -0.42]] },
      { line: [[0.09, 0.95], [0.80, -0.39]] },
    ],
  },
  pullover: {
    base: 'bench', benchDef: 0, view: [70, 18], imp: 'dumbbell', twoHand: 'db',
    all: { leg: BENCH_LEG },
    keys: [{ arm: fa(104, 165, -60, 28, 0) }, { arm: fa(104, 128, -60, 25, 0) }, { arm: fa(104, 90, -60, 20, 0) }],
  },
  /* ---------- Arme ---------- */
  curl: {
    upper: true, view: [40, 8], imp: 'dumbbell', grip: true, gripDef: 'supinated',
    keys: [{ arm: fa(72, 10, 0, 8, 0) }, { arm: fa(78, 12, 0, 75, 0) }, { arm: fa(82, 16, 0, 138, 0) }],
  },
  triceps_pushdown: {
    upper: true, view: [50, 8], imp: 'cable', cable: { at: [0, 2.15, 0.45] }, twoHand: 'bar', grip: true, gripDef: 'pronated',
    all: { rot: [8, 0, 0] },
    keys: [{ arm: fa(85, 16, 0, 105, 180) }, { arm: fa(85, 13, 0, 55, 180) }, { arm: fa(85, 10, 0, 6, 180) }],
  },
  overhead_extension: {
    upper: true, view: [60, 8], imp: 'dumbbell', twoHand: 'db',
    keys: [{ arm: fa(100, 158, 0, 140, 90) }, { arm: fa(100, 163, 0, 80, 90) }, { arm: fa(100, 168, 0, 12, 90) }],
  },
  skull_crusher: {
    base: 'bench', benchDef: 0, view: [70, 18], imp: 'ez_bar', grip: true, gripDef: 'pronated',
    all: { leg: BENCH_LEG },
    keys: [{ arm: fa(92, 105, 0, 115, 180) }, { arm: fa(92, 100, 0, 60, 180) }, { arm: fa(92, 95, 0, 8, 180) }],
  },
  kickback: {
    view: [75, 10], imp: 'dumbbell',
    all: { root: [0, 0.86, -0.12], rot: [55, 0, 0], spine: [3, 0, 0], neck: [-18, 0, 0], legL: STANCE(0.12, 0.22), legR: STANCE(0.12, -0.12) },
    keys: [{ arm: fa(-90, 35, 0, 95, 90) }, { arm: fa(-90, 40, 0, 50, 90) }, { arm: fa(-90, 45, 0, 3, 90) }],
  },
  wrist_curl: {
    view: [55, 14], imp: 'dumbbell', fix: ['seat'], grip: true, gripDef: 'supinated',
    all: { root: LOWER.seated.root, leg: LOWER.seated.leg, rot: [22, 0, 0], spine: [8, 0, 0] },
    keys: [{ arm: fa(78, 28, 0, 70, 0, [-45, 0]) }, { arm: fa(78, 28, 0, 70, 0, [0, 0]) }, { arm: fa(78, 28, 0, 70, 0, [45, 0]) }],
  },
  /* ---------- Beine / Hüfte ---------- */
  squat: {
    view: [55, 10], imp: 'barbell',
    armsBy: { barbell: { arm: BACKBAR }, smith: { arm: BACKBAR }, dumbbell: { arm: GOBLET }, kettlebell: { arm: GOBLET }, plate: { arm: GOBLET },
      default: { keys: [{ arm: fa(86, 126, 0, 8, 90) }, { arm: fa(87, 110, 0, 8, 90) }, { arm: fa(88, 86, 0, 8, 90) }] } },
    all: { leg: STANCE(0.16, 0.03, { pole: [0.28, 0, 1], fy: 12 }) },
    keys: [
      { root: [0, 0.54, -0.19], rot: [38, 0, 0], spine: [5, 0, 0], neck: [-28, 0, 0] },
      { root: [0, 0.76, -0.10], rot: [22, 0, 0], spine: [3, 0, 0], neck: [-16, 0, 0] },
      { root: [0, 0.962, 0], rot: [0, 0, 0] },
    ],
  },
  leg_press: {
    view: [75, 14], imp: 'machine', fix: ['leg_press'],
    all: { root: [0, 0.50, 0], rot: [-48, 0, 0], arm: MACH_HANDS },
    keys: [
      { leg: il(0.15, 0.74, 0.38, { pole: [0.3, 0, 1], fp: 45 }) },
      { leg: il(0.15, 0.86, 0.50, { pole: [0.3, 0, 1], fp: 45 }) },
      { leg: il(0.15, 0.97, 0.61, { pole: [0.3, 0, 1], fp: 45 }) },
    ],
  },
  split_squat: {
    view: [70, 8], imp: 'dumbbell', armsBy: { barbell: { arm: BACKBAR }, default: { arm: HANG } },
    all: { legL: il(0.12, 0.075, 0.36), legR: il(0.12, 0.11, -0.40, { pole: [0.1, 0, 1], fp: -45 }) },
    keys: [
      { root: [0, 0.56, -0.03], rot: [8, 0, 0] },
      { root: [0, 0.72, -0.03], rot: [5, 0, 0] },
      { root: [0, 0.885, -0.03], rot: [2, 0, 0] },
    ],
  },
  lunge: {
    view: [70, 8], imp: 'dumbbell', armsBy: { barbell: { arm: BACKBAR }, default: { arm: HANG } },
    keys: [
      { root: [0, 0.56, 0.08], rot: [8, 0, 0], legL: il(0.12, 0.075, 0.48), legR: il(0.12, 0.11, -0.30, { fp: -45 }) },
      { root: [0, 0.82, -0.04], rot: [5, 0, 0], legL: il(0.12, 0.20, 0.20, { fp: -10 }), legR: il(0.12, 0.08, -0.22, { fp: -8 }) },
      { root: [0, 0.962, -0.17], rot: [0, 0, 0], legL: il(0.11, 0.075, -0.15), legR: il(0.11, 0.075, -0.19) },
    ],
  },
  step_up: {
    view: [70, 8], imp: 'dumbbell', fix: ['box'], box: { z: 0.38, h: 0.42 },
    armsBy: { barbell: { arm: BACKBAR }, default: { arm: HANG } },
    keys: [
      { root: [0, 0.90, 0.04], rot: [18, 0, 0], legL: il(0.11, 0.495, 0.38), legR: il(0.11, 0.075, -0.02) },
      { root: [0, 1.17, 0.24], rot: [12, 0, 0], legL: il(0.11, 0.495, 0.38), legR: il(0.11, 0.30, 0.12, { fp: -20 }) },
      { root: [0, 1.38, 0.36], rot: [0, 0, 0], legL: il(0.11, 0.495, 0.38), legR: il(0.11, 0.495, 0.33) },
    ],
  },
  deadlift: {
    view: [62, 10], imp: 'barbell', grip: true, gripDef: 'pronated',
    all: { leg: STANCE(0.13, -0.02) },
    armsBy: { trap_bar: { trap: true }, default: {} },
    keys: [
      { root: [0, 0.60, -0.33], rot: [58, 0, 0], spine: [4, 0, 0], neck: [-26, 0, 0], arm: ia(0.24, 0.225, 0.12, 'w', [0.3, 0, -1], 180) },
      { root: [0, 0.76, -0.22], rot: [42, 0, 0], spine: [3, 0, 0], neck: [-18, 0, 0], arm: ia(0.24, 0.50, 0.12, 'w', [0.3, 0, -1], 180) },
      { root: [0, 0.962, -0.02], rot: [-2, 0, 0], arm: ia(0.24, 0.84, 0.10, 'w', [0.3, 0, -1], 180) },
    ],
  },
  rdl: {
    view: [70, 10], imp: 'barbell', grip: true, gripDef: 'pronated',
    all: { leg: STANCE(0.13, -0.05, { pole: [0.2, 0, 1] }) },
    keys: [
      { root: [0, 0.91, -0.30], rot: [68, 0, 0], spine: [5, 0, 0], neck: [-30, 0, 0], arm: ia(0.22, 0.44, 0.13, 'w', [0.3, 0, -1], 180) },
      { root: [0, 0.95, -0.17], rot: [38, 0, 0], spine: [3, 0, 0], neck: [-15, 0, 0], arm: ia(0.22, 0.71, 0.12, 'w', [0.3, 0, -1], 180) },
      { root: [0, 0.962, -0.02], rot: [-2, 0, 0], arm: ia(0.22, 0.85, 0.10, 'w', [0.3, 0, -1], 180) },
    ],
  },
  good_morning: {
    view: [70, 10], imp: 'barbell',
    all: { leg: STANCE(0.14, -0.04), arm: BACKBAR },
    keys: [
      { root: [0, 0.91, -0.28], rot: [70, 0, 0], spine: [4, 0, 0], neck: [-30, 0, 0] },
      { root: [0, 0.95, -0.16], rot: [38, 0, 0], spine: [2, 0, 0], neck: [-15, 0, 0] },
      { root: [0, 0.962, -0.01], rot: [0, 0, 0] },
    ],
  },
  kb_swing: {
    view: [70, 8], imp: 'kettlebell', twoHand: 'kb', kbDir: 'arm',
    all: { leg: STANCE(0.17, 0.02, { pole: [0.35, 0, 1], fy: 15 }) },
    keys: [
      { root: [0, 0.82, -0.24], rot: [62, 0, 0], neck: [-25, 0, 0], arm: ia(0.04, 0.56, -0.06, 'w', [0.2, 0, -1], 90) },
      { root: [0, 0.93, -0.06], rot: [15, 0, 0], neck: [-6, 0, 0], arm: ia(0.04, 0.86, 0.32, 'w', [0.2, 0, -1], 90) },
      { root: [0, 0.962, 0.0], rot: [-3, 0, 0], arm: ia(0.04, 1.38, 0.58, 'w', [0.2, 0, -1], 90) },
    ],
  },
  hip_thrust: {
    view: [72, 16], imp: 'barbell', fix: ['bench_side'], benchSide: { z: -0.47, top: 0.42 },
    armsBy: { barbell: { arm: ia(0.30, -0.05, 0.20, 'p', [1, 0.3, -0.5], 180) }, default: { arm: fa(0, 80, 0, 20, 90) } },
    all: { leg: il(0.16, 0.075, 0.52, { pole: [0.3, 0, 1] }), neck: [18, 0, 0] },
    keys: [
      { torso: [[0.52, -0.33], -38] },
      { torso: [[0.53, -0.34], -64] },
      { torso: [[0.54, -0.35], -88] },
    ],
  },
  leg_extension: {
    view: [60, 10], imp: 'machine', fix: ['machine_seat', 'pad_shin_front'],
    all: { root: [0, 0.60, 0], rot: [-8, 0, 0], arm: MACH_HANDS },
    keys: [{ leg: fl(88, 3, 92, 5) }, { leg: fl(86, 3, 45, 0) }, { leg: fl(84, 3, 3, -5) }],
  },
  leg_curl: {
    view: [70, 18], imp: 'machine', fix: ['prone_bench', 'pad_shin_back'],
    all: { root: [0, 0.675, 0], rot: [90, 0, 0], neck: [-12, 0, 0], arm: ia(0.24, 0.50, 0.70, 'w', [0.6, 0, -1], 90) },
    keys: [{ leg: fl(0, 2, 4, -10) }, { leg: fl(4, 2, 60, 0) }, { leg: fl(8, 2, 112, 5) }],
    alt: {
      seated: {
        fix: ['machine_seat', 'pad_shin_back'], view: [60, 10],
        all: { root: [0, 0.60, 0], rot: [-8, 0, 0], arm: MACH_HANDS },
        keys: [{ leg: fl(86, 3, 6, -5) }, { leg: fl(87, 3, 55, 0) }, { leg: fl(88, 3, 108, 5) }],
      },
    },
  },
  calf_raise: {
    view: [70, 6], imp: 'bodyweight',
    armsBy: { barbell: { arm: BACKBAR }, smith: { arm: BACKBAR }, default: { arm: HANG } },
    keys: [
      { root: [0, 0.962, 0], leg: il(0.11, 0.075, 0.03, { fp: 0 }) },
      { root: [0, 1.0, 0.03], leg: il(0.11, 0.113, 0.06, { fp: -19 }) },
      { root: [0, 1.03, 0.06], leg: il(0.11, 0.139, 0.104, { fp: -38 }) },
    ],
    alt: {
      seated: {
        fix: ['seat', 'thighpad'], ownMachine: true, all: { root: LOWER.seated.root, arm: fa(70, 25, 0, 60, 90) },
        keys: [{ leg: fl(88, 5, 88, 12) }, { leg: fl(88, 5, 88, -8) }, { leg: fl(88, 5, 88, -30) }],
      },
    },
  },
  hip_abduction: {
    view: [20, 16], imp: 'machine', fix: ['machine_seat', 'pad_thigh_out'],
    all: { root: [0, 0.60, 0], rot: [-10, 0, 0], arm: MACH_HANDS },
    keys: [{ leg: fl(85, 3, 85) }, { leg: fl(85, 18, 85) }, { leg: fl(85, 34, 85) }],
    alt: {
      standing: {
        fix: [], view: [10, 8],
        all: { root: [0, 0.962, 0], rot: [0, 0, -3], arm: HANG, legR: STANCE(0.10, 0.02) },
        keys: [{ legL: fl(0, 2, 4, 0) }, { legL: fl(0, 18, 4, 0) }, { legL: fl(0, 34, 4, 0) }],
      },
      side: {
        fix: ['mat'], view: [0, 18],
        all: { root: [0, 0.17, 0], rot: [0, 0, 90], legR: fl(0, 0, 0, 0), armR: fa(0, 170, 0, 30, 90), armL: fa(10, 20, 0, 60, 90), neck: [0, -12, 0] },
        keys: [{ legL: fl(0, 2, 2, 0) }, { legL: fl(0, 20, 2, 0) }, { legL: fl(0, 38, 2, 0) }],
      },
    },
  },
  hip_adduction: {
    view: [20, 16], imp: 'machine', fix: ['machine_seat', 'pad_thigh_in'],
    all: { root: [0, 0.60, 0], rot: [-10, 0, 0], arm: MACH_HANDS },
    keys: [{ leg: fl(85, 38, 85) }, { leg: fl(85, 20, 85) }, { leg: fl(85, 4, 85) }],
  },
  /* ---------- Rumpf ---------- */
  plank: {
    view: [65, 14], fix: ['mat'], imp: 'bodyweight', static: true, dur: 4,
    all: { arm: flat(ia(0.10, 0.05, 0.78, 'w', [0.1, -0.3, 1], 90)), leg: il(0.10, 0.115, -0.82, { pole: [0, 0, 1], fp: -80 }) },
    keys: [{ line: [[0.115, -0.82], [0.36, 0.46]] }, { line: [[0.115, -0.82], [0.365, 0.46]], chest: [-1.5, 0, 0], clav: [1.5, 0] }],
  },
  side_plank: {
    view: [0, 14], fix: ['mat'], imp: 'bodyweight', static: true, dur: 4,
    all: {
      armR: flat(ia(0.53, 0.05, 0.30, 'w', [0, -1, 0], 90, 'w')), armL: fa(0, 90, 0, 0, 90),
      leg: fl(0, 0, 2, 0), neck: [0, 6, 0],
    },
    keys: [{ root: [0, 0.385, 0], rot: [0, 0, 76] }, { root: [0, 0.395, 0], rot: [0, 0, 75], chest: [-1.5, 0, 0] }],
  },
  crunch: {
    view: [72, 16], fix: ['mat'], imp: 'bodyweight',
    all: { root: [0, 0.125, 0], rot: [-90, 0, 0], leg: il(0.13, 0.075, 0.52, { pole: [0.15, 0, 1] }), arm: ia(0.13, 0.40, 0.08, 'c', [1, 0.2, 0.1], 90) },
    keys: [
      { spine: [0, 0, 0], chest: [0, 0, 0], neck: [5, 0, 0] },
      { spine: [12, 0, 0], chest: [10, 0, 0], neck: [15, 0, 0] },
      { spine: [22, 0, 0], chest: [20, 0, 0], neck: [22, 0, 0] },
    ],
    alt: {
      kneeling: {
        fix: ['mat'], cable: { at: [0, 2.1, 0.25] }, twoHand: 'rope', view: [70, 8],
        all: { root: [0, 0.56, -0.04], leg: fl(28, 4, 92, -85), rot: [28, 0, 0], arm: ia(0.10, 0.40, 0.14, 'c', [1, -0.5, 0.4], 90) },
        keys: [{ spine: [0, 0, 0], chest: [0, 0, 0] }, { spine: [18, 0, 0], chest: [14, 0, 0] }, { spine: [34, 0, 0], chest: [26, 0, 0], neck: [10, 0, 0] }],
      },
    },
  },
  hanging_leg_raise: {
    view: [60, 6], fix: ['pullup_bar'], imp: 'bodyweight',
    all: { root: [0, 1.16, 0.02], arm: ia(0.30, 2.27, 0.0, 'w', [0.9, -1, 0.1], 180) },
    keys: [
      { leg: fl(5, 0, 10, -20) },
      { leg: fl(50, 0, 30, -20), rot: [-5, 0, 0] },
      { leg: fl(100, 0, 20, -20), rot: [-14, 0, 0], spine: [8, 0, 0] },
    ],
  },
  dead_bug: {
    view: [60, 22], fix: ['mat'], imp: 'bodyweight',
    all: { root: [0, 0.125, 0], rot: [-90, 0, 0], neck: [4, 0, 0], armR: fa(90, 90, 0, 0, 90), legL: fl(90, 4, 90, 0) },
    keys: [
      { armL: fa(90, 90, 0, 0, 90), legR: fl(90, 4, 90, 0) },
      { armL: fa(90, 132, 0, 0, 90), legR: fl(55, 4, 45, 0) },
      { armL: fa(90, 172, 0, 0, 90), legR: fl(18, 4, 4, -10) },
    ],
  },
  pallof: {
    view: [20, 8], imp: 'cable', cable: { at: [-1.25, 1.27, 0.05] }, twoHand: 'handle',
    all: { root: [0, 0.94, 0], leg: STANCE(0.17, 0.02, { pole: [0.3, 0, 1] }) },
    keys: [
      { arm: ia(0.04, 0.10, 0.17, 'c', [0.9, -0.6, -0.3], 90) },
      { arm: ia(0.03, 0.12, 0.40, 'c', [0.9, -0.6, -0.3], 90) },
      { arm: ia(0.03, 0.13, 0.60, 'c', [0.8, -0.6, -0.4], 90) },
    ],
  },
  carry: {
    view: [40, 8], imp: 'dumbbell', cyclic: true, dur: 1.15, static: false,
    keys: cycle(
      { root: [0, 0.93, 0], rot: [2, 0, 0], spine: [0, 0, 3], legL: fl(24, 2, 6, 6), legR: fl(-14, 2, 24, -14), armL: fa(0, 9, 0, 4, 90), armR: fa(0, 9, 0, 4, 90) },
      { root: [0, 0.965, 0], rot: [2, 0, 0], spine: [0, 0, 0], legL: fl(2, 2, 6, 0), legR: fl(22, 2, 62, -4), armL: fa(0, 9, 0, 4, 90), armR: fa(0, 9, 0, 4, 90) },
    ),
  },
  ab_wheel: {
    view: [70, 14], fix: ['mat'], imp: 'ab_wheel', twoHand: 'wheel',
    all: { leg: il(0.10, 0.08, -0.40, { pole: [0, -1, 0.3], pf: 'w', fp: -170 }) },
    keys: [
      { root: [0, 0.34, 0.37], rot: [80, 0, 0], spine: [-2, 0, 0], neck: [-10, 0, 0], arm: ia(0.08, 0.09, 1.32, 'w', [0.3, -0.5, -1], 180) },
      { root: [0, 0.44, 0.27], rot: [72, 0, 0], spine: [6, 0, 0], arm: ia(0.08, 0.09, 1.06, 'w', [0.3, -0.5, -1], 180) },
      { root: [0, 0.50, 0.10], rot: [60, 0, 0], spine: [20, 0, 0], chest: [6, 0, 0], arm: ia(0.08, 0.09, 0.76, 'w', [0.3, -0.5, -1], 180) },
    ],
  },
  back_extension: {
    view: [72, 10], fix: ['hyper'], imp: 'bodyweight',
    all: { root: [0, 0.98, 0], leg: il(0.10, 0.36, -0.62, { pole: [0, 0, 1], fp: 45 }), arm: ia(-0.04, 0.16, 0.16, 'c', [1, -0.5, 0.2], 90) },
    keys: [{ rot: [140, 0, 0], spine: [10, 0, 0] }, { rot: [95, 0, 0], spine: [5, 0, 0] }, { rot: [48, 0, 0], spine: [0, 0, 0], neck: [-6, 0, 0] }],
  },
  bird_dog: {
    view: [55, 16], fix: ['mat'], imp: 'bodyweight',
    all: {
      root: [0, 0.52, 0], rot: [84, 0, 0], neck: [-6, 0, 0],
      armL: flat(ia(0.20, 0.035, 0.50, 'w', [0.2, -0.3, -1], 90)),
      legR: il(0.10, 0.075, -0.46, { pole: [0, -1, 0.3], pf: 'w', fp: -170 }),
    },
    keys: [
      { armR: flat(ia(0.20, 0.035, 0.50, 'w', [0.2, -0.3, -1], 90)), legL: il(0.10, 0.075, -0.46, { pole: [0, -1, 0.3], pf: 'w', fp: -170 }) },
      { armR: flat(ia(0.17, 0.32, 0.82, 'w', [0.2, -0.3, -1], 90), 0), legL: il(0.10, 0.30, -0.70, { pole: [0, -1, 0.2], pf: 'w', fp: -140 }) },
      { armR: flat(ia(0.14, 0.60, 1.10, 'w', [0.2, -0.3, -1], 90), 0), legL: il(0.10, 0.52, -0.90, { pole: [0, -1, 0], pf: 'w', fp: -95 }) },
    ],
  },
  cable_chop: {
    view: [20, 8], imp: 'cable', cable: { at: [-1.05, 2.05, -0.15] }, twoHand: 'handle',
    all: { root: [0, 0.93, 0], leg: STANCE(0.20, 0.02, { pole: [0.4, 0, 1], fy: 10 }) },
    keys: [
      { rot: [0, -8, 0], spine: [0, 4, -12], chest: [0, 4, -22], armL: ia(-0.08, 0.45, 0.36, 'c', [0.3, -1, -0.3], 90), armR: ia(0.12, 0.45, 0.36, 'c', [0.6, -1, -0.3], 90) },
      { rot: [0, 0, 0], spine: [2, 0, 0], chest: [2, 0, 0], armL: ia(0.02, 0.15, 0.46, 'c', [0.6, -1, -0.3], 90), armR: ia(-0.02, 0.15, 0.46, 'c', [0.6, -1, -0.3], 90) },
      { rot: [0, 8, 0], spine: [4, -4, 12], chest: [6, -4, 22], armL: ia(0.12, -0.15, 0.42, 'c', [0.6, -1, -0.3], 90), armR: ia(-0.08, -0.15, 0.42, 'c', [0.3, -1, -0.3], 90) },
    ],
  },
  /* ---------- Sonstiges / Cardio ---------- */
  stretch: {
    upper: true, view: [35, 8], imp: 'bodyweight',
    keys: [{ arm: HANG }, { arm: fa(40, 95, 0, 15, 90), chest: [-2, 0, 0] }, { arm: fa(30, 168, 0, 6, 90), chest: [-6, 0, 0], spine: [-3, 0, 0], neck: [-8, 0, 0] }],
  },
  cardio_run: {
    view: [72, 6], imp: 'bodyweight', cyclic: true, dur: 0.72,
    keys: cycle(
      { root: [0, 0.95, 0], rot: [8, 0, 0], spine: [0, 0, 5], legL: fl(30, 2, 12, 5), legR: fl(-18, 2, 72, -25), armL: fa(90, -32, 0, 92, 90), armR: fa(90, 40, 0, 86, 90) },
      { root: [0, 0.925, 0], rot: [8, 0, 0], spine: [0, 0, 0], legL: fl(2, 2, 32, 10), legR: fl(48, 2, 108, -10), armL: fa(90, 4, 0, 88, 90), armR: fa(90, 4, 0, 88, 90) },
    ),
  },
  cardio_bike: {
    view: [72, 8], imp: 'bodyweight', cyclic: true, dur: 1.0, fix: ['bike'],
    all: { rot: [32, 0, 0], neck: [-22, 0, 0], arm: ia(0.20, 1.06, 0.42, 'w', [0.4, -0.6, -1], 180) },
    keys: bikeKeys(),
  },
  cardio_row: {
    view: [75, 10], imp: 'bodyweight', fix: ['rower'], twoHand: 'bar',
    all: { leg: il(0.12, 0.33, 0.62, { pole: [0.2, 0.2, 1], fp: 55 }) },
    keys: [
      { root: [0, 0.47, 0.02], rot: [25, 0, 0], neck: [-14, 0, 0], arm: ia(0.12, 0.70, 0.78, 'w', [0.6, -0.2, -1], 180) },
      { root: [0, 0.47, -0.16], rot: [2, 0, 0], arm: ia(0.12, 0.69, 0.38, 'w', [0.6, -0.2, -1], 180) },
      { root: [0, 0.47, -0.235], rot: [-18, 0, 0], neck: [6, 0, 0], arm: ia(0.12, 0.80, -0.14, 'w', [0.6, -0.4, -1], 180) },
    ],
  },
};

/* ------------------------------------------------------------------ *
 * Clip-Kompilierung: Ebenen zusammenführen, Hilfsformen auflösen
 * ------------------------------------------------------------------ */
const GRIP_PR = { supinated: 0, neutral: 90, pronated: 180, wide: 180, close: 180 };
// Griff als absolute Handstellung (Grad Pronation ab Untergriff): 0 = Untergriff, 90 = Handflächen zueinander,
// 180 = Obergriff. Für IK-Arme rechnet applyPose daraus die Unterarmdrehung (absGrip) – unabhängig davon,
// wie die IK den Oberarm dreht. Sonst zeigten z. B. beim Bankdrücken die Handflächen nach außen.
const GRIP_ABS = { supinated: 0, neutral: 90, pronated: 180, wide: 180, close: 180 };
// Kurzhantel-Bankdrücken: Handflächen zueinander (neutraler Griff) als Standard der App; Obergriff nur,
// wenn die Variante ihn ausdrücklich nennt (Name, Aufbau oder Hinweise).
// Griffwechsel während der Bewegung (Werte je Schlüsselpose, Grad wie GRIP_ABS): Arnold Press dreht von Untergriff zu Obergriff
// (gilt für IK-Arme als absolute Stellung, für FK-Arme als Pronation); Pronation/Supination dreht nur den Unterarm.
const GRIP_TURN = { arnold_press: [0, 95, 180], pronation_supination: [0, 90, 180] };
const OVERGRIP_RX = /obergriff|handfl(?:ä|ae)chen\s+(?:richtung|zu den)\s+f(?:ü|ue)(?:ß|ss)en?/i;
function variantGrip(variant, animName, imp) {
  const g = variant && variant.grip;
  if (animName === 'bench_press' && imp === 'dumbbell' && g === 'pronated') {
    const txt = [variant.name, ...(variant.setup || []), ...(variant.cues || [])].join(' ');
    if (!OVERGRIP_RX.test(txt)) return 'neutral';
  }
  return g;
}

function flatten(layer) {
  if (!layer) return {};
  const o = { ...layer };
  if (o.arm) { if (!o.armL) o.armL = o.arm; if (!o.armR) o.armR = o.arm; delete o.arm; }
  if (o.leg) { if (!o.legL) o.legL = o.leg; if (!o.legR) o.legR = o.leg; delete o.leg; }
  return o;
}

function lineToRoot(line) {
  const [[ay, az], [sy, sz]] = line;
  const dy = sy - ay, dz = sz - az, len = Math.hypot(dy, dz) || 1;
  const uy = dy / len, uz = dz / len;
  const L = RIG.leg - 0.005;
  return { root: [0, ay + uy * L, az + uz * L], rot: [Math.atan2(uz, uy) / DEG, 0, 0] };
}

function torsoToRoot(torso) {
  const [[sy, sz], pitch] = torso;
  const p = pitch * DEG;
  return { root: [0, sy - RIG.torso * Math.cos(p), sz - RIG.torso * Math.sin(p)], rot: [pitch, 0, 0] };
}

function compileClip(variant) {
  const animName = variant && CLIPS[variant.anim] ? variant.anim : 'stretch';
  let d = CLIPS[animName];
  const pos = variant && variant.position;
  if (d.alt && pos && d.alt[pos]) d = { ...d, ...d.alt[pos] };
  const imp = (variant && variant.implement) || d.imp || 'bodyweight';
  const ab = d.armsBy ? (d.armsBy[imp] || d.armsBy.default || {}) : {};
  const armsAt = (i) => flatten(ab.keys ? ab.keys[Math.min(i, ab.keys.length - 1)] : ab);
  let lower = null;
  let benchAngle = null;
  if (d.base === 'bench') {
    benchAngle = Number.isFinite(variant && variant.bench) ? variant.bench : (pos === 'seated' ? 85 : (d.benchDef || 0));
    benchAngle = clamp(benchAngle, -20, 90);
    lower = { root: [0, 0.555, 0.30], rot: [-(90 - benchAngle), 0, 0] };
  } else if (d.upper && pos === 'seated') {
    lower = { ...LOWER.seated };
    if (Number.isFinite(variant.bench)) {
      benchAngle = clamp(variant.bench, 45, 90);
      lower.rot = [-(90 - benchAngle), 0, 0];
    }
  } else if (d.upper && pos === 'kneeling') {
    lower = { ...LOWER.kneeling };
  }
  const freeW = ['barbell', 'dumbbell', 'ez_bar', 'kettlebell', 'plate', 'bodyweight'].includes(imp);
  const incl = d.base === 'bench' && benchAngle && freeW && benchAngle <= 60 ? benchAngle : 0;
  const rotX = (v, deg) => {
    const c = Math.cos(deg * DEG), sn = Math.sin(deg * DEG);
    return [v[0], v[1] * c + v[2] * sn, -v[1] * sn + v[2] * c];
  };
  const inclineArm = (A) => {
    if (!A || !incl) return A;
    if (A.ik && (A.f || 'c') === 'c') {
      const [gx, gy] = RIG.gh;
      const r = rotX([A.ik[0] - gx, A.ik[1] - gy, A.ik[2]], incl);
      return { ...A, ik: [r[0] + gx, r[1] + gy, r[2]], pole: rotX(A.pole || [0.4, -0.4, -1], incl) };
    }
    if (A.sh) return { ...A, sh: [A.sh[0], A.sh[1] + incl * Math.sin(A.sh[0] * DEG), A.sh[2]] };
    return A;
  };
  const grip = variantGrip(variant, animName, imp) || (d.grip ? d.gripDef : null);
  const gripPr = d.grip && grip && GRIP_PR[grip] !== undefined ? GRIP_PR[grip] : null;
  // Neutraler Griff auf der Bank (Kurzhantel): Ellbogen näher am Körper (Ellbogen zeigen schräg Richtung Hüfte)
  const tuck = animName === 'bench_press' && imp === 'dumbbell' && grip === 'neutral'
    ? (A) => (A && A.ik ? { ...A, pole: [(A.pole || [0.4, -0.4, -1])[0] * 0.7, (A.pole || [0.4, -0.4, -1])[1] - 0.5, (A.pole || [0.4, -0.4, -1])[2]] } : A)
    : null;
  const keys = d.keys.map((k, i) => {
    let p = Object.assign({}, flatten(DEFAULT_POSE), flatten(d.all), flatten(k), armsAt(i));
    if (p.line) Object.assign(p, lineToRoot(p.line));
    if (p.torso) Object.assign(p, torsoToRoot(p.torso));
    if (lower) {
      const keepRot = p.rot;
      Object.assign(p, flatten(lower));
      if (!lower.rot && d.upper) p.rot = keepRot;
      const pitch = p.rot ? p.rot[0] : 0;
      if (pitch) for (const sd of ['legL', 'legR']) if (p[sd] && p[sd].hip) p[sd] = { ...p[sd], hip: [p[sd].hip[0] + pitch, p[sd].hip[1], p[sd].hip[2]] };
    }
    delete p.line; delete p.torso; delete p.trap;
    if (tuck) { p.armL = tuck(p.armL); p.armR = tuck(p.armR); }
    if (incl) { p.armL = inclineArm(p.armL); p.armR = inclineArm(p.armR); }
    if (gripPr !== null) {
      for (const s of ['armL', 'armR']) {
        const sup = grip === 'mixed' && s === 'armL';
        p[s] = { ...p[s], pr: sup ? 0 : gripPr };
        const turn = variant && GRIP_TURN[variant.id];
        const tv = turn ? turn[Math.min(i, turn.length - 1)] : null;
        if (p[s].ik) p[s].gp = sup ? 0 : tv !== null ? tv : (GRIP_ABS[grip] !== undefined ? GRIP_ABS[grip] : gripPr);
        else if (tv !== null) p[s].pr = tv;
        // Handgelenkcurls: im Obergriff hebt die Streckung den Handrücken (Vorzeichen tauschen); beim Drehen bleibt das Handgelenk ruhig
        if (animName === 'wrist_curl' && p[s].wr) p[s].wr = turn ? [0, 0] : grip === 'pronated' ? [-p[s].wr[0], p[s].wr[1]] : p[s].wr;
      }
    }
    return p;
  });
  const fix = new Set(d.fix || []);
  if (d.base === 'bench' || (benchAngle !== null && d.upper)) fix.add('bench');
  if (pos === 'seated' && d.upper && benchAngle === null) fix.add('seat');
  if (variant && Array.isArray(variant.equipment)) {
    if (variant.equipment.includes('treadmill') && animName === 'cardio_run') fix.add('treadmill');
    if (variant.equipment.includes('box') && animName !== 'step_up' && d.upper) fix.add('box');
  }
  // Handschluss: Faust an Gerät/Griff, sonst locker
  let handGrip = ['barbell', 'ez_bar', 'smith', 'trap_bar', 'dumbbell', 'kettlebell', 'cable', 'band', 'machine', 'rings', 'trx', 'landmine', 'ab_wheel', 'sled'].includes(imp) ? 1 : 0.3;
  if (imp === 'plate') handGrip = 0.65;
  if (['pullup_bar', 'dip_bars', 'low_bar', 'bike', 'rower'].some((f) => fix.has(f))) handGrip = 1;
  if (d.handGrip !== undefined) handGrip = d.handGrip;
  const twoHand = d.twoHand || (imp === 'plate' ? 'plate' : null) || (imp === 'landmine' ? 'landmine' : null) ||
    (imp === 'ab_wheel' ? 'wheel' : null);
  return {
    name: animName, def: d, keys, imp, fix, benchAngle, twoHand, handGrip,
    cyclic: !!d.cyclic, isStatic: !!d.static, view: d.view || [35, 8],
    dur: d.cyclic || d.static ? (d.dur || 1) : clamp((variant && variant.rep_time) || d.dur || 3, 1.5, 8),
    cable: d.cable || null, kbDir: d.kbDir || 'down', box: d.box, benchSide: d.benchSide,
    trap: imp === 'trap_bar',
  };
}

/* Catmull-Rom über verschachtelte Posen-Objekte */
function cr(p0, p1, p2, p3, t) {
  const t2 = t * t, t3 = t2 * t;
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
}
function interp(a, b, c, d, f) {
  if (typeof b === 'number') {
    return cr(typeof a === 'number' ? a : b, b, typeof c === 'number' ? c : b, typeof d === 'number' ? d : (typeof c === 'number' ? c : b), f);
  }
  if (Array.isArray(b)) {
    if (!Array.isArray(c) || c.length !== b.length) return f < 0.5 ? b : c;
    const out = new Array(b.length);
    for (let i = 0; i < b.length; i++) out[i] = interp(a && a[i], b[i], c[i], d && d[i], f);
    return out;
  }
  if (b && typeof b === 'object') {
    if (!c || typeof c !== 'object') return b;
    const ikB = !!b.ik, ikC = !!c.ik;
    if (ikB !== ikC) return f < 0.5 ? b : c;
    const out = {};
    for (const k of Object.keys(b)) {
      if (k in c) out[k] = interp(a && a[k], b[k], c[k], d && d[k], f);
      else out[k] = b[k];
    }
    return out;
  }
  return f < 0.5 ? b : (c === undefined ? b : c);
}

function sampleClip(clip, t) {
  const K = clip.keys, n = K.length;
  if (n === 1) return K[0];
  if (clip.cyclic) {
    const s = (((t % 1) + 1) % 1) * n;
    const i = Math.floor(s) % n, f = s - Math.floor(s);
    return interp(K[(i - 1 + n) % n], K[i], K[(i + 1) % n], K[(i + 2) % n], f);
  }
  const u = ease(t < 0.5 ? t * 2 : 2 - t * 2);
  const s = u * (n - 1);
  const i = Math.min(Math.floor(s), n - 2), f = s - i;
  return interp(K[Math.max(i - 1, 0)], K[i], K[i + 1], K[Math.min(i + 2, n - 1)], f);
}

/* ------------------------------------------------------------------ *
 * Skelett + Körper
 * ------------------------------------------------------------------ */
let V = null; // temporäre Objekte
function initTemps() {
  if (V) return;
  V = {
    v: Array.from({ length: 12 }, () => new T.Vector3()),
    q: Array.from({ length: 6 }, () => new T.Quaternion()),
    m: new T.Matrix4(),
    ax: { x: new T.Vector3(1, 0, 0), y: new T.Vector3(0, 1, 0), z: new T.Vector3(0, 0, 1) },
    qa: new T.Quaternion(),
    s: Array.from({ length: 4 }, () => new T.Quaternion()),
    b: new T.Vector3(),
  };
}

// Quaternion aus Folge von [achse, grad] (äußere zuerst)
function setQ(q, ...rots) {
  q.identity();
  for (const [a, deg] of rots) if (deg) q.multiply(V.qa.setFromAxisAngle(V.ax[a], deg * DEG));
  return q;
}

/* Körper aus dem Asset: gehäutetes MakeHuman-Mesh + Treiber-Knochen + Verdeckungs-Proxys für Pins */
function buildBody(asset) {
  const hu = createHuman(T, asset, { top: false }); // nur Sporthose: Muskeln leuchten direkt auf der Haut
  const B = hu.bones;
  // Treiber-Maße an das Asset koppeln (IK, Linien-/Rumpf-Hilfen der Clips)
  Object.assign(DIM, hu.dims);
  // IK-Zielpunkt = Faustmitte (Griff), damit Stangen & Griffe exakt dort liegen, wo der Clip sie vorsieht
  DIM.grip = Math.abs(hu.gripLocal[1]);
  TWIST = hu.twistShare || 0.35;
  const off = (n) => B[n].position;
  RIG.torso = off('spine').y + off('chest').y + off('clavL').y + off('upperL').y;
  RIG.leg = -off('thighL').y + DIM.thigh + DIM.shin;
  RIG.gh = [off('clavL').x + off('upperL').x, off('clavL').y + off('upperL').y];
  // unsichtbare Ellipsoide je Knochen (nur Raycast), kein Rendering
  const proxyGeo = new T.SphereGeometry(1, 12, 8);
  const proxyMat = new T.MeshBasicMaterial({ visible: false });
  const proxies = [];
  for (const [bone, c, r] of hu.proxies) {
    if (!B[bone]) continue;
    const m = new T.Mesh(proxyGeo, proxyMat);
    m.position.set(c[0], c[1], c[2]); m.scale.set(r[0], r[1], r[2]);
    m.userData.noBounds = true;
    B[bone].add(m);
    proxies.push(m);
  }
  hu.mesh.castShadow = true;
  hu.mesh.userData.noBounds = true;
  return {
    root: hu.mesh, bones: B, human: hu, meshes: proxies,
    gripLocal: hu.gripLocal, anchors: hu.anchors, grip: [0.3, 0.3], gripDef: 0.3,
    geos: [proxyGeo], mats: [proxyMat],
  };
}

/* Hüllquader des gehäuteten Körpers in der aktuellen Pose (jeder step-te Vertex, CPU-Skinning) */
function skinnedBox(rig, box, step = 17) {
  const m = rig.root, pos = m.geometry.attributes.position, v = V.b;
  for (let i = 0; i < pos.count; i += step) {
    v.fromBufferAttribute(pos, i);
    m.boneTransform(i, v);
    box.expandByPoint(v.applyMatrix4(m.matrixWorld));
  }
  return box;
}

/* Zwei-Knochen-IK (analytisch). sign +1 Arm (Unterarm schwingt nach +Z), -1 Bein.
 * Liefert den Beugewinkel (Grad); der Unterarm-Zwischenknochen (Twist) wird mitgesetzt. */
function solveIK(up, lo, a, b, target, pole, sign, s, pr, tw) {
  const [S, d, p, E, u, yA, zA, xA, w] = V.v;
  const parent = up.parent;
  S.copy(up.position).applyMatrix4(parent.matrixWorld);
  d.subVectors(target, S);
  let dist = d.length();
  if (dist < 1e-6) { d.set(0, -1, 0); dist = 1e-6; } else d.divideScalar(dist);
  dist = clamp(dist, Math.abs(a - b) + 0.02, a + b - 1e-4);
  const cosA = clamp((a * a + dist * dist - b * b) / (2 * a * dist), -1, 1);
  const sinA = Math.sqrt(1 - cosA * cosA);
  p.copy(pole).addScaledVector(d, -pole.dot(d));
  if (p.lengthSq() < 1e-8) {
    p.set(0, 0, sign > 0 ? -1 : 1).addScaledVector(d, -d.z * (sign > 0 ? -1 : 1));
    if (p.lengthSq() < 1e-8) p.set(1, 0, 0);
  }
  p.normalize();
  E.copy(S).addScaledVector(d, a * cosA).addScaledVector(p, a * sinA);
  u.subVectors(E, S).normalize();
  w.copy(p).multiplyScalar(cosA).addScaledVector(d, -sinA); // senkrecht zu u, Richtung Pol
  yA.copy(u).negate();
  zA.copy(w).multiplyScalar(-sign);
  xA.crossVectors(yA, zA).normalize();
  V.m.makeBasis(xA, yA, zA);
  const qW = V.q[0].setFromRotationMatrix(V.m);
  const qP = parent.getWorldQuaternion(V.q[1]);
  up.quaternion.copy(qP.invert().multiply(qW));
  const cosC = clamp((a * a + b * b - dist * dist) / (2 * a * b), -1, 1);
  const bend = (Math.PI - Math.acos(cosC)) / DEG;
  setForeQ(lo, tw, -sign * bend, s, pr || 0);
  return bend;
}

/* Unterarm (bzw. Unterschenkel): Beugung um X, Pronation um die Längsachse; Twist-Knochen anteilig */
let TWIST = 0.35;
function setForeQ(lo, tw, flex, s, pr) {
  setQ(lo.quaternion, ['x', flex], ['y', -s * pr]);
  if (tw) setQ(tw.quaternion, ['x', flex], ['y', -s * pr * TWIST]);
}

function framePoint(out, v, f, s, B) {
  out.set(v[0] * s, v[1], v[2]);
  if (f === 'c') B.chest.localToWorld(out);
  else if (f === 'p') B.pelvis.localToWorld(out);
  return out;
}
function frameDir(out, v, f, s, B) {
  out.set(v[0] * s, v[1], v[2]);
  if (f === 'c') out.applyQuaternion(B.chest.getWorldQuaternion(V.q[4]));
  else if (f === 'p') out.applyQuaternion(B.pelvis.getWorldQuaternion(V.q[4]));
  return out;
}

/* Flache Hand am Boden: Handfläche nach unten, Finger in Blickrichtung des Körpers.
 * IK zielt auf das Handgelenk; Pronation so gewählt, dass das Handgelenk kaum verdreht. */
function flatHand(B, sfx, s, A, tgt, pol) {
  const up = B['upper' + sfx], fo = B['fore' + sfx], ha = B['hand' + sfx], tw = B['foreTw' + sfx];
  const [f, x, y, z, w] = [V.v[0], V.v[1], V.v[2], V.v[3], V.v[11]];
  f.set(0, 0, 1).applyQuaternion(B.pelvis.getWorldQuaternion(V.q[4]));
  f.y = 0;
  if (f.lengthSq() < 1e-6) f.set(0, 0, 1);
  f.normalize();
  if (A.fy) f.applyAxisAngle(V.ax.y, s * A.fy * DEG);
  // Handrahmen: Y = −Fingerrichtung, Z (Handfläche) = unten, X = Y × Z
  y.copy(f).negate(); z.set(0, -1, 0); x.crossVectors(y, z);
  V.m.makeBasis(x, y, z);
  const qH = V.q[2].setFromRotationMatrix(V.m);
  // Handgelenk-Ziel: Griffpunkt minus Handlänge entlang der Finger, knapp über dem Boden
  w.copy(tgt).addScaledVector(f, -RIG.palm);
  w.y = Math.max(0.024, tgt.y - 0.012);
  solveIK(up, fo, DIM.upper, DIM.fore, w, pol, 1, s, 0, tw);
  // Pronation: X-Achse des Unterarms möglichst parallel zur Hand-X-Achse
  up.updateMatrixWorld(true);
  const qF = fo.getWorldQuaternion(V.q[3]);
  const fx = V.v[4].set(1, 0, 0).applyQuaternion(qF), fz = V.v[5].set(0, 0, 1).applyQuaternion(qF);
  const th = Math.atan2(-x.dot(fz), x.dot(fx));
  const pr = -s * th / DEG;
  const flex = 2 * Math.atan2(fo.quaternion.x, fo.quaternion.w) / DEG; // reine X-Drehung vor der Pronation
  setForeQ(fo, tw, flex, s, pr);
  fo.updateMatrixWorld(true);
  const qF2 = fo.getWorldQuaternion(V.q[3]);
  ha.quaternion.copy(qF2.invert().multiply(qH));
}

/* Absoluter Griff: Unterarm so drehen, dass die Handfläche (Hand-Z) dorthin zeigt, wo sie bei diesem Griff
 * anatomisch hingehört. Bezug ist der Brustkorb: Untergriff = Handfläche zeigt in Beugerichtung der Schulter
 * (Arm hängt → vorn, Arm vorn/zur Decke → Richtung Kopf, Arm über Kopf → hinten); Obergriff = Gegenrichtung;
 * neutral = Handflächen zueinander. Liegt der Unterarm fast seitlich (kein eindeutiger Bezug), bleibt fallbackPr. */
function absGrip(B, sfx, s, gp, fallbackPr) {
  const fo = B['fore' + sfx], ha = B['hand' + sfx], tw = B['foreTw' + sfx];
  const [d, up, fr, lat, p, m, z0, yw, c] = [V.v[0], V.v[1], V.v[2], V.v[3], V.v[4], V.v[5], V.v[6], V.v[7], V.v[8]];
  fo.updateMatrixWorld(true);
  const qC = B.chest.getWorldQuaternion(V.q[4]);
  up.set(0, 1, 0).applyQuaternion(qC); fr.set(0, 0, 1).applyQuaternion(qC); lat.set(s, 0, 0).applyQuaternion(qC);
  const qF = fo.getWorldQuaternion(V.q[3]);
  yw.set(0, 1, 0).applyQuaternion(qF);
  d.copy(yw).negate(); // Unterarm-Richtung Ellbogen → Hand
  // Untergriff-Richtung: Unterarm in der Sagittalebene um 90° Richtung Beugung gedreht, dann ⟂ zum Unterarm
  p.copy(up).multiplyScalar(d.dot(fr)).addScaledVector(fr, -d.dot(up));
  p.addScaledVector(d, -p.dot(d));
  const flex = 2 * Math.atan2(fo.quaternion.x, fo.quaternion.w) / DEG; // reine X-Drehung (IK mit pr = 0)
  if (p.lengthSq() < 0.04) { setForeQ(fo, tw, flex, s, fallbackPr || 0); return; }
  p.normalize();
  // zur Körpermitte (medial), senkrecht zu Unterarm und Untergriff-Richtung
  m.copy(lat).negate(); m.addScaledVector(d, -m.dot(d)).addScaledVector(p, -m.dot(p));
  if (m.lengthSq() < 1e-6) { m.crossVectors(d, p); if (m.dot(lat) > 0) m.negate(); }
  m.normalize();
  const a = gp * DEG;
  p.multiplyScalar(Math.cos(a)).addScaledVector(m, Math.sin(a)); // Ziel-Handfläche
  // aktuelle Handfläche (pr = 0) und Drehwinkel um die Unterarm-Längsachse
  z0.set(0, 0, 1).applyQuaternion(qF.multiply(ha.quaternion));
  const phi = Math.atan2(yw.dot(c.crossVectors(z0, p)), z0.dot(p));
  setForeQ(fo, tw, flex, s, -s * phi / DEG);
}

function applyPose(rig, P) {
  const B = rig.bones;
  B.pelvis.position.set(P.root[0], P.root[1], P.root[2]);
  setQ(B.pelvis.quaternion, ['y', P.rot[1]], ['x', P.rot[0]], ['z', P.rot[2]]);
  for (const k of ['spine', 'chest', 'neck', 'head']) {
    const r = P[k] || [0, 0, 0];
    setQ(B[k].quaternion, ['y', r[2]], ['x', r[0]], ['z', -r[1]]);
  }
  for (const [sfx, s] of [['L', 1], ['R', -1]]) {
    const c = P.clav || [0, 0];
    setQ(B['clav' + sfx].quaternion, ['z', s * c[0]], ['y', -s * c[1]]);
  }
  B.pelvis.updateMatrixWorld(true);
  const tgt = V.v[9], pol = V.v[10];
  for (const [sfx, s] of [['L', 1], ['R', -1]]) {
    const A = P['arm' + sfx] || HANG;
    const up = B['upper' + sfx], fo = B['fore' + sfx], ha = B['hand' + sfx], tw = B['foreTw' + sfx];
    const fw = A.ik ? clamp(A.flat || 0, 0, 1) : 0;
    if (A.ik) {
      framePoint(tgt, A.ik, A.f || 'c', s, B);
      frameDir(pol, A.pole || [0.4, -0.4, -1], A.pf || 'c', s, B);
      if (fw < 0.999) {
        solveIK(up, fo, DIM.upper, DIM.fore + DIM.grip, tgt, pol, 1, s, A.gp !== undefined ? 0 : A.pr, tw);
        const wr = A.wr || [0, 0];
        setQ(ha.quaternion, ['x', -wr[0]], ['z', s * wr[1]]);
        if (A.gp !== undefined) absGrip(B, sfx, s, A.gp, A.pr);
      }
      if (fw > 0.001) {
        const S = V.s;
        if (fw < 0.999) { S[0].copy(up.quaternion); S[1].copy(fo.quaternion); S[2].copy(tw.quaternion); S[3].copy(ha.quaternion); }
        flatHand(B, sfx, s, A, tgt, pol);
        if (fw < 0.999) {
          up.quaternion.copy(S[0].slerp(up.quaternion, fw)); fo.quaternion.copy(S[1].slerp(fo.quaternion, fw));
          tw.quaternion.copy(S[2].slerp(tw.quaternion, fw)); ha.quaternion.copy(S[3].slerp(ha.quaternion, fw));
        }
      }
    } else {
      const [pl, el, rot] = A.sh || [0, 8, 0];
      setQ(up.quaternion, ['y', -s * pl], ['z', s * el], ['y', s * (pl + rot)]);
      setForeQ(fo, tw, -(A.el || 0), s, A.pr || 0);
      const wr = A.wr || [0, 0];
      setQ(ha.quaternion, ['x', -wr[0]], ['z', s * wr[1]]);
    }
    // Handschluss (Morph): Griff am Gerät, locker ohne, offen bei flacher Hand
    rig.grip[s > 0 ? 0 : 1] = (A.g !== undefined ? A.g : rig.gripDef) * (1 - fw);
  }
  if (rig.human) rig.human.setGrip(rig.grip[0], rig.grip[1]);
  for (const [sfx, s] of [['L', 1], ['R', -1]]) {
    const L = P['leg' + sfx];
    const th = B['thigh' + sfx], sn = B['shin' + sfx], ft = B['foot' + sfx];
    if (L.ik) {
      framePoint(tgt, L.ik, L.f || 'w', s, B);
      frameDir(pol, L.pole || [0.15, 0, 1], L.pf || 'p', s, B);
      solveIK(th, sn, DIM.thigh, DIM.shin, tgt, pol, -1, s, 0, null);
      if (L.an !== undefined && L.fp === undefined) setQ(ft.quaternion, ['y', s * (L.fy || 0)], ['x', -L.an]);
      else {
        th.updateMatrixWorld(true);
        const qW = setQ(V.q[2], ['y', P.rot[1] + s * (L.fy || 0)], ['x', -(L.fp || 0)]);
        const qS = sn.getWorldQuaternion(V.q[3]);
        ft.quaternion.copy(qS.invert().multiply(qW));
      }
    } else {
      const h = L.hip || [0, 0, 0];
      setQ(th.quaternion, ['x', -h[0]], ['z', s * h[1]], ['y', s * h[2]]);
      setQ(sn.quaternion, ['x', L.kn || 0]);
      setQ(ft.quaternion, ['y', s * (L.fy || 0)], ['x', -(L.an || 0)]);
    }
  }
  B.pelvis.updateMatrixWorld(true);
}

/* ------------------------------------------------------------------ *
 * Geräte & Implements (prozedural)
 * ------------------------------------------------------------------ */
function makeMaterials() {
  // Realistischere Oberflächen: verchromte Stange, Rändelstahl, Gummi-Hantelscheiben, Kunstleder-Polster, pulverbeschichteter Rahmen
  const std = (color, rough, metal = 0, extra = {}) => {
    const m = new T.MeshStandardMaterial({ color, roughness: rough, metalness: metal, ...extra });
    m.userData.base = color; // Grundfarbe (helles Thema), siehe SCENE_THEME.mats
    return m;
  };
  return {
    metal: std('#dfe3e6', 0.2, 1.0),        // Chrom (Stange, Griffe)
    steel: std('#b9c0c5', 0.34, 0.95),      // gebürsteter Stahl (Hülsen, Verschlüsse)
    plate: std('#1f2422', 0.86, 0.0),       // Gummi (Scheiben, Hantelköpfe)
    plateRim: std('#46504b', 0.5, 0.35),    // Metallring / Kanten
    iron: std('#2c3230', 0.62, 0.45),       // Gusseisen (Kettlebell)
    pad: std('#262c2a', 0.5, 0.0),          // Kunstleder-Polster
    frame: std('#47504c', 0.4, 0.55),       // pulverbeschichteter Stahlrahmen
    cable: std('#2a302d', 0.42, 0.3),       // ummanteltes Stahlseil
    band: std('#e0663e', 0.7, 0.0),         // Widerstandsband (Latex)
    mat: std('#3a4641', 0.95, 0.0),         // Trainingsmatte
  };
}

function rboxGeo(w, h, d, r) {
  r = Math.min(r, w / 2 - 1e-3, h / 2 - 1e-3);
  const s = new T.Shape();
  const x = -w / 2 + r, y = -h / 2 + r, W = w - 2 * r, H = h - 2 * r;
  s.moveTo(x, y - r); s.lineTo(x + W, y - r); s.quadraticCurveTo(x + W + r, y - r, x + W + r, y);
  s.lineTo(x + W + r, y + H); s.quadraticCurveTo(x + W + r, y + H + r, x + W, y + H + r);
  s.lineTo(x, y + H + r); s.quadraticCurveTo(x - r, y + H + r, x - r, y + H); s.lineTo(x - r, y);
  s.quadraticCurveTo(x - r, y - r, x, y - r);
  const bev = Math.min(r * 0.6, d / 4);
  const g = new T.ExtrudeGeometry(s, { depth: Math.max(d - 2 * bev, 1e-3), bevelEnabled: true, bevelSize: bev, bevelThickness: bev, bevelSegments: 3, curveSegments: 5 });
  g.center();
  return g;
}

function createEquipment(rig, clip, mats, variant) {
  const B = rig.bones;
  const group = new T.Group();
  const updaters = [];
  const geos = [];
  const tmp = Array.from({ length: 8 }, () => new T.Vector3()); // Zwischenwerte (keine Allokation pro Frame)
  const UP = new T.Vector3(0, 1, 0);
  const attached = []; // Meshes, die an Knochen hängen
  let implementAnchor = null;
  let benchAnchor = null;

  const G = (g) => { geos.push(g); return g; };
  const mesh = (geo, mat, parent = group) => { const m = new T.Mesh(G(geo), mat); parent.add(m); if (parent !== group && !(parent.isGroup && parent.userData.equip)) attached.push(m); return m; };
  const cylGeo = (r, h, seg = 20) => new T.CylinderGeometry(r, r, h, seg);
  const segMesh = (r, mat, parent = group, seg = 12) => mesh(cylGeo(r, 1, seg), mat, parent);
  const setSeg = (m, a, b) => {
    const d = tmp[4].subVectors(b, a); const len = d.length() || 1e-4;
    m.position.copy(a).addScaledVector(d, 0.5);
    m.quaternion.setFromUnitVectors(UP, d.divideScalar(len));
    m.scale.set(1, len, 1);
  };
  const staticSeg = (r, mat, a, b, seg = 12) => { const m = segMesh(r, mat, group, seg); setSeg(m, a, b); return m; };
  const GL = rig.gripLocal || [0, -DIM.grip, 0];
  const grip = (sfx, out) => B['hand' + sfx].localToWorld(out.set(sfx === 'L' ? GL[0] : -GL[0], GL[1], GL[2]));
  const v3 = (x, y, z) => new T.Vector3(x, y, z);

  // Polster: Oberflächen-Mittellinie a→b, Normale n (zum Körper)
  const pad = (a, b, n, w = 0.30, t = 0.065, mat = mats.pad) => {
    const d = new T.Vector3().subVectors(b, a); const len = d.length(); d.normalize();
    const nn = n.clone().addScaledVector(d, -n.dot(d)).normalize();
    const m = mesh(rboxGeo(w, t, len, 0.022), mat);
    const x = new T.Vector3().crossVectors(nn, d).normalize();
    V.m.makeBasis(x, nn, d); m.quaternion.setFromRotationMatrix(V.m);
    m.position.copy(a).addScaledVector(d, len / 2).addScaledVector(nn, -t / 2);
    return m;
  };
  const post = (x, z, yTop, r = 0.022) => { if (yTop > 0.03) staticSeg(r, mats.frame, v3(x, 0, z), v3(x, yTop, z)); };
  const footBase = (x0, x1, z) => staticSeg(0.02, mats.frame, v3(x0, 0.02, z), v3(x1, 0.02, z));

  const P = B.pelvis.getWorldPosition(new T.Vector3());
  const imp0 = clip.imp;
  const pitch = clip.keys[0].rot[0];

  function bench(angle, opts = {}) {
    const th = angle * DEG;
    const front = v3(0, Math.cos(th), Math.sin(th));
    const u = v3(0, Math.sin(th), -Math.cos(th));
    const back0 = P.clone().addScaledVector(front, -0.115);
    const H = P.y - 0.115;
    const flat = Math.abs(angle) <= 8;
    const s0 = flat ? -0.46 : -0.04, s1 = opts.backLen || (flat ? 0.88 : 0.80);
    const a = back0.clone().addScaledVector(u, s0), b = back0.clone().addScaledVector(u, s1);
    pad(a, b, front, opts.w || 0.30);
    benchAnchor = back0.clone().addScaledVector(u, (s0 + s1) / 2);
    let zMin = Math.min(a.z, b.z), zMax = Math.max(a.z, b.z);
    if (!flat) {
      const sa = v3(0, H, P.z - 0.08), sb = v3(0, H, P.z + (opts.seatLen || 0.40));
      pad(sa, sb, UP, opts.w || 0.30);
      zMin = Math.min(zMin, sa.z); zMax = Math.max(zMax, sb.z);
      post(0, (sa.z + sb.z) / 2, H - 0.065);
      const mid = back0.clone().addScaledVector(u, s1 * 0.55).addScaledVector(front, -0.065);
      if (mid.y > 0.12) staticSeg(0.022, mats.frame, mid, v3(0, Math.max(H - 0.1, 0.05), P.z + 0.02));
      post(0, P.z - 0.02, Math.max(H - 0.1, 0.05));
    } else {
      const e0 = a.clone().addScaledVector(front, -0.065), e1 = b.clone().addScaledVector(front, -0.065);
      const dz = Math.sign(e1.z - e0.z) * 0.12;
      post(0, e0.z + dz, e0.y); post(0, e1.z - dz, e1.y);
    }
    staticSeg(0.024, mats.frame, v3(0, 0.025, zMin + 0.05), v3(0, 0.025, zMax - 0.05));
    footBase(-0.2, 0.2, zMin + 0.08); footBase(-0.2, 0.2, zMax - 0.08);
  }

  function seat(withBack) {
    const H = P.y - 0.115;
    if (H < 0.12) return;
    if (withBack) { bench(clamp(90 + pitch, 45, 95), { seatLen: 0.40, backLen: 0.62, w: 0.34 }); return; }
    pad(v3(0, H, P.z - 0.16), v3(0, H, P.z + 0.22), UP, 0.36, 0.07);
    post(0, P.z + 0.03, H - 0.07, 0.03);
    staticSeg(0.03, mats.frame, v3(-0.2, 0.02, P.z + 0.03), v3(0.2, 0.02, P.z + 0.03));
    staticSeg(0.03, mats.frame, v3(0, 0.02, P.z - 0.17), v3(0, 0.02, P.z + 0.23));
    benchAnchor = v3(0, H, P.z + 0.03);
  }

  // ---------- Fixtures ----------
  const fix = clip.fix;
  const gL0 = grip('L', new T.Vector3()), gR0 = grip('R', new T.Vector3());
  if (fix.has('bench')) bench(clip.benchAngle !== null ? clip.benchAngle : 0);
  if (fix.has('seat')) seat(false);
  if (fix.has('machine_seat')) seat(true);
  if (fix.has('prone_bench')) {
    const top = P.y - 0.115;
    pad(v3(0, top, P.z - 0.42), v3(0, top, P.z + 0.80), UP, 0.32);
    post(0, P.z - 0.25, top - 0.065, 0.03); post(0, P.z + 0.62, top - 0.065, 0.03);
    staticSeg(0.024, mats.frame, v3(0, 0.025, P.z - 0.4), v3(0, 0.025, P.z + 0.8));
    footBase(-0.22, 0.22, P.z - 0.35); footBase(-0.22, 0.22, P.z + 0.75);
    const hz = (gL0.z + gR0.z) / 2;
    staticSeg(0.016, mats.metal, v3(-0.3, (gL0.y + gR0.y) / 2, hz), v3(0.3, (gL0.y + gR0.y) / 2, hz));
    benchAnchor = v3(0, top, P.z + 0.2);
  }
  if (fix.has('bench_side')) {
    const bs = clip.benchSide;
    const m = mesh(rboxGeo(1.1, 0.07, 0.32, 0.022), mats.pad);
    m.position.set(0, bs.top - 0.035, bs.z);
    post(-0.42, bs.z, bs.top - 0.07, 0.03); post(0.42, bs.z, bs.top - 0.07, 0.03);
    staticSeg(0.024, mats.frame, v3(-0.5, 0.025, bs.z), v3(0.5, 0.025, bs.z));
    benchAnchor = v3(0, bs.top, bs.z);
  }
  if (fix.has('pullup_bar')) {
    const y = (gL0.y + gR0.y) / 2, z = (gL0.z + gR0.z) / 2;
    const zb = z - 0.62;
    staticSeg(0.016, mats.metal, v3(-0.72, y, z), v3(0.72, y, z), 16);
    for (const x of [-0.62, 0.62]) {
      post(x, zb, y + 0.12, 0.032);
      staticSeg(0.022, mats.frame, v3(x, y + 0.1, zb), v3(x, y, z));
      staticSeg(0.026, mats.frame, v3(x, 0.02, zb - 0.2), v3(x, 0.02, zb + 0.45));
    }
    staticSeg(0.026, mats.frame, v3(-0.62, y + 0.12, zb), v3(0.62, y + 0.12, zb));
  }
  if (fix.has('dip_bars')) {
    for (const g of [gL0, gR0]) {
      const y = g.y - 0.0, z0 = g.z - 0.38, z1 = g.z + 0.25;
      staticSeg(0.02, mats.metal, v3(g.x, y, z0), v3(g.x, y, z1), 16);
      post(g.x, z0 + 0.03, y, 0.026); post(g.x, z1 - 0.03, y, 0.026);
      staticSeg(0.024, mats.frame, v3(g.x, 0.02, z0 - 0.05), v3(g.x, 0.02, z1 + 0.05));
    }
  }
  if (fix.has('low_bar') && imp0 !== 'rings' && imp0 !== 'trx') {
    const y = (gL0.y + gR0.y) / 2, z = (gL0.z + gR0.z) / 2;
    staticSeg(0.016, mats.metal, v3(-0.62, y, z), v3(0.62, y, z), 16);
    for (const x of [-0.62, 0.62]) { post(x, z, 1.45, 0.03); staticSeg(0.025, mats.frame, v3(x, 0.02, z - 0.3), v3(x, 0.02, z + 0.3)); }
  }
  if (fix.has('box')) {
    const bx = clip.box || { z: 0.55, h: 0.45 };
    const m = mesh(rboxGeo(0.56, bx.h, 0.44, 0.03), mats.pad);
    m.position.set(0, bx.h / 2, bx.z + 0.04);
    benchAnchor = v3(0, bx.h, bx.z);
  }
  if (fix.has('footplate')) {
    const a = B.footL.localToWorld(v3(0, -0.09, 0.05)), b = B.footR.localToWorld(v3(0, -0.09, 0.05));
    const m = mesh(rboxGeo(0.56, 0.035, 0.30, 0.012), mats.frame);
    m.position.addVectors(a, b).multiplyScalar(0.5);
    B.footL.getWorldQuaternion(m.quaternion);
    post(0, m.position.z + 0.05, m.position.y - 0.1, 0.025);
  }
  if (fix.has('thighpad')) {
    const a = B.thighL.localToWorld(v3(0, -0.34, 0.13)), b = B.thighR.localToWorld(v3(0, -0.34, 0.13));
    const r = mesh(cylGeo(0.055, 0.5, 20), mats.pad); r.position.addVectors(a, b).multiplyScalar(0.5); r.rotation.z = Math.PI / 2;
    staticSeg(0.02, mats.frame, r.position.clone().add(v3(0, 0, 0.08)), v3(0, 0.02, r.position.z + 0.1));
  }
  const rollerOn = (zSide) => {
    const g = new T.Group(); g.userData.equip = true;
    B.shinL.add(g); attached.push(g);
    const r = mesh(cylGeo(0.05, 0.46, 20), mats.pad, g); r.rotation.z = Math.PI / 2; r.position.set(-0.095, -0.35, zSide);
    for (const x of [0.17, -0.36]) { const l = segMesh(0.016, mats.frame, g); setSeg(l, v3(x, 0.0, 0), v3(x, -0.35, zSide)); }
  };
  if (fix.has('pad_shin_front')) rollerOn(0.095);
  if (fix.has('pad_shin_back')) rollerOn(-0.095);
  for (const [k, inner] of [['pad_thigh_out', false], ['pad_thigh_in', true]]) {
    if (!fix.has(k)) continue;
    for (const [sfx, s] of [['L', 1], ['R', -1]]) {
      const g = new T.Group(); g.userData.equip = true; B['thigh' + sfx].add(g); attached.push(g);
      const m = mesh(rboxGeo(0.05, 0.24, 0.16, 0.02), mats.pad, g);
      m.position.set((inner ? -0.11 : 0.11) * s, -0.33, 0.0);
    }
  }
  if (fix.has('leg_press')) {
    seat(true);
    const pl = mesh(rboxGeo(0.62, 0.04, 0.42, 0.015), mats.frame);
    updaters.push(() => {
      const a = B.footL.localToWorld(tmp[0].set(0, -0.10, 0.05)), b = B.footR.localToWorld(tmp[1].set(0, -0.10, 0.05));
      pl.position.addVectors(a, b).multiplyScalar(0.5);
      B.footL.getWorldQuaternion(pl.quaternion);
    });
    const dir = v3(0, Math.sin(45 * DEG), Math.cos(45 * DEG));
    for (const x of [-0.36, 0.36]) staticSeg(0.022, mats.steel, v3(x, 0.35, 0.10), v3(x, 0.35, 0.10).addScaledVector(dir, 1.25));
    staticSeg(0.03, mats.frame, v3(0, 0.025, -0.6), v3(0, 0.025, 1.0));
    post(-0.36, 0.95, 1.2, 0.025); post(0.36, 0.95, 1.2, 0.025);
  }
  if (fix.has('hyper')) {
    const a = B.thighL.localToWorld(v3(-0.095, -0.12, 0.11));
    const r = mesh(cylGeo(0.075, 0.44, 24), mats.pad); r.position.copy(a); r.rotation.z = Math.PI / 2;
    const c = B.shinL.localToWorld(v3(-0.095, -0.33, -0.08));
    const r2 = mesh(cylGeo(0.045, 0.36, 20), mats.pad); r2.position.copy(c); r2.rotation.z = Math.PI / 2;
    staticSeg(0.03, mats.frame, v3(0, a.y - 0.08, a.z - 0.02), v3(0, c.y - 0.05, c.z - 0.02));
    post(0, a.z - 0.05, a.y - 0.08, 0.03); post(0, c.z, c.y - 0.05, 0.03);
    staticSeg(0.028, mats.frame, v3(0, 0.025, c.z - 0.1), v3(0, 0.025, a.z + 0.15));
    benchAnchor = a.clone();
  }
  if (fix.has('bike')) {
    const sy = P.y - 0.115;
    const saddle = mesh(rboxGeo(0.16, 0.05, 0.26, 0.02), mats.pad); saddle.position.set(0, sy - 0.02, P.z + 0.02);
    const crank = v3(0, 0.30, 0.20);
    staticSeg(0.022, mats.frame, v3(0, sy - 0.05, P.z), crank);
    const hb = v3(0, (gL0.y + gR0.y) / 2, (gL0.z + gR0.z) / 2);
    staticSeg(0.016, mats.metal, v3(-0.26, hb.y, hb.z), v3(0.26, hb.y, hb.z));
    staticSeg(0.022, mats.frame, v3(0, hb.y - 0.02, hb.z - 0.03), v3(0, 0.55, 0.52));
    staticSeg(0.03, mats.frame, v3(0, 0.55, 0.52), crank);
    const fw = mesh(cylGeo(0.24, 0.05, 32), mats.steel); fw.rotation.z = Math.PI / 2; fw.position.set(0, 0.32, 0.62);
    staticSeg(0.025, mats.frame, v3(0, 0.03, -0.55), v3(0, 0.03, 0.75));
    footBase(-0.25, 0.25, -0.5); footBase(-0.25, 0.25, 0.7);
    staticSeg(0.022, mats.frame, v3(0, 0.03, -0.45), v3(0, sy - 0.05, P.z));
    const arms = ['L', 'R'].map(() => segMesh(0.014, mats.metal));
    const pedals = ['L', 'R'].map(() => mesh(new T.BoxGeometry(0.1, 0.02, 0.07), mats.steel));
    updaters.push(() => {
      ['L', 'R'].forEach((sfx, i) => {
        const p = B['foot' + sfx].localToWorld(tmp[0].set(0, -0.09, 0.04));
        pedals[i].position.copy(p); B['foot' + sfx].getWorldQuaternion(pedals[i].quaternion);
        setSeg(arms[i], tmp[1].set(p.x * 0.6, crank.y, crank.z), tmp[2].set(p.x * 0.6, p.y, p.z));
      });
    });
    benchAnchor = saddle.position.clone();
  }
  if (fix.has('rower')) {
    staticSeg(0.03, mats.steel, v3(0, 0.30, -1.0), v3(0, 0.30, 1.0));
    post(0, -0.95, 0.30, 0.025); footBase(-0.22, 0.22, -0.95);
    const hous = mesh(cylGeo(0.26, 0.16, 32), mats.frame); hous.rotation.z = Math.PI / 2; hous.position.set(0, 0.50, 1.10);
    footBase(-0.28, 0.28, 1.15);
    staticSeg(0.025, mats.frame, v3(0, 0.30, 0.95), v3(0, 0.40, 1.02));
    const fp = mesh(rboxGeo(0.46, 0.03, 0.26, 0.01), mats.frame);
    fp.position.addVectors(B.footL.localToWorld(v3(0, -0.09, 0.05)), B.footR.localToWorld(v3(0, -0.09, 0.05))).multiplyScalar(0.5);
    B.footL.getWorldQuaternion(fp.quaternion);
    const st = mesh(rboxGeo(0.30, 0.05, 0.30, 0.02), mats.pad);
    updaters.push(() => { const p = B.pelvis.getWorldPosition(tmp[0]); st.position.set(0, 0.355, p.z); });
    const chain = segMesh(0.005, mats.cable);
    const handle = segMesh(0.016, mats.plate);
    updaters.push(() => {
      const a = grip('L', tmp[2]), b = grip('R', tmp[3]);
      const d = tmp[0].subVectors(a, b).normalize().multiplyScalar(0.06);
      setSeg(handle, tmp[5].copy(a).add(d), tmp[6].copy(b).sub(d));
      const m = tmp[1].addVectors(a, b).multiplyScalar(0.5);
      setSeg(chain, m, tmp[2].set(0, 0.56, 0.98));
    });
    benchAnchor = v3(0, 0.38, P.z);
  }
  if (fix.has('treadmill')) {
    const belt = mesh(rboxGeo(0.62, 0.07, 1.6, 0.03), mats.pad); belt.position.set(0, 0.035, 0.05);
    for (const x of [-0.36, 0.36]) { staticSeg(0.02, mats.frame, v3(x, 0.07, 0.75), v3(x, 1.05, 0.62)); staticSeg(0.016, mats.metal, v3(x, 1.0, 0.62), v3(x, 1.0, 0.25)); }
    staticSeg(0.016, mats.metal, v3(-0.36, 1.05, 0.62), v3(0.36, 1.05, 0.62));
    const con = mesh(rboxGeo(0.34, 0.03, 0.16, 0.01), mats.frame); con.position.set(0, 1.08, 0.70); con.rotation.x = -0.5;
  }

  // ---------- Implement ----------
  const imp = clip.imp;
  const two = clip.twoHand;
  const midGrip = (out) => out.addVectors(grip('L', tmp[0]), grip('R', tmp[1])).multiplyScalar(0.5);

  function barbellGroup(kind) {
    const g = new T.Group(); g.userData.equip = true; group.add(g);
    const ez = kind === 'ez_bar';
    const half = ez ? 0.62 : 1.0, sleeveIn = ez ? 0.40 : 0.65;
    if (ez) {
      const pts = [[-sleeveIn, 0], [-0.30, 0], [-0.22, 0.03], [-0.12, -0.01], [0.12, -0.01], [0.22, 0.03], [0.30, 0], [sleeveIn, 0]];
      for (let i = 0; i < pts.length - 1; i++) { const m = segMesh(0.013, mats.metal, g); setSeg(m, v3(pts[i][0], 0, pts[i][1]), v3(pts[i + 1][0], 0, pts[i + 1][1])); }
    } else {
      const sh = mesh(cylGeo(0.0135, sleeveIn * 2, 16), mats.metal, g); sh.rotation.z = Math.PI / 2;
    }
    const pr = ez ? 0.17 : 0.225;
    for (const s of [1, -1]) {
      const sl = mesh(cylGeo(0.026, half - sleeveIn, 16), mats.steel, g); sl.rotation.z = Math.PI / 2; sl.position.x = s * (sleeveIn + (half - sleeveIn) / 2);
      const col = mesh(cylGeo(0.035, 0.03, 16), mats.steel, g); col.rotation.z = Math.PI / 2; col.position.x = s * (sleeveIn + 0.015);
      const n = ez ? 1 : 2;
      for (let i = 0; i < n; i++) {
        const p = mesh(cylGeo(pr - i * 0.04, 0.045, 36), mats.plate, g); p.rotation.z = Math.PI / 2; p.position.x = s * (sleeveIn + 0.06 + i * 0.05);
        const rim = mesh(new T.TorusGeometry(pr - i * 0.04 - 0.004, 0.006, 8, 40), mats.plateRim, g); rim.rotation.y = Math.PI / 2; rim.position.x = s * (sleeveIn + 0.083 + i * 0.05);
      }
    }
    return g;
  }
  const orientAlong = (obj, dir) => obj.quaternion.setFromUnitVectors(V.ax.x, dir);

  function dumbbell(parent) {
    const g = new T.Group(); g.userData.equip = true; parent.add(g);
    const h = mesh(cylGeo(0.016, 0.16, 12), mats.metal, g); h.rotation.z = Math.PI / 2;
    for (const s of [1, -1]) {
      const hd = mesh(new T.CylinderGeometry(0.058, 0.058, 0.075, 6), mats.plate, g); hd.rotation.z = Math.PI / 2; hd.position.x = s * 0.115;
      const cap = mesh(cylGeo(0.03, 0.012, 16), mats.steel, g); cap.rotation.z = Math.PI / 2; cap.position.x = s * 0.158;
    }
    return g;
  }
  function kettlebell(parent) {
    const g = new T.Group(); g.userData.equip = true; parent.add(g);
    const hd = mesh(new T.TorusGeometry(0.058, 0.012, 10, 28, Math.PI * 1.25), mats.iron, g); hd.rotation.z = -Math.PI * 0.125; hd.position.y = -0.0;
    const bell = mesh(new T.SphereGeometry(0.095, 28, 20), mats.iron, g); bell.position.y = -0.135; bell.scale.set(1, 0.92, 1);
    return g;
  }

  if (imp === 'barbell' || imp === 'ez_bar' || imp === 'smith') {
    const g = barbellGroup(imp);
    updaters.push(() => { midGrip(g.position); orientAlong(g, tmp[2].subVectors(grip('L', tmp[0]), grip('R', tmp[1])).normalize()); });
    implementAnchor = () => g.position;
    if (imp === 'smith') {
      const c = midGrip(new T.Vector3());
      for (const x of [-0.78, 0.78]) { staticSeg(0.022, mats.steel, v3(c.x + x, 0, c.z - 0.03), v3(c.x + x, 2.25, c.z - 0.03)); }
      staticSeg(0.03, mats.frame, v3(-0.8, 2.25, c.z - 0.03), v3(0.8, 2.25, c.z - 0.03));
    }
  } else if (imp === 'trap_bar') {
    const g = new T.Group(); g.userData.equip = true; group.add(g);
    const hex = mesh(new T.TorusGeometry(0.40, 0.014, 8, 6), mats.metal, g); hex.rotation.x = Math.PI / 2; hex.rotation.z = Math.PI / 6;
    for (const s of [1, -1]) {
      const hdl = mesh(cylGeo(0.016, 0.24, 12), mats.metal, g); hdl.rotation.x = Math.PI / 2; hdl.position.x = s * 0.30;
      const sl = mesh(cylGeo(0.026, 0.32, 16), mats.steel, g); sl.rotation.z = Math.PI / 2; sl.position.x = s * 0.58;
      const p = mesh(cylGeo(0.225, 0.05, 36), mats.plate, g); p.rotation.z = Math.PI / 2; p.position.x = s * 0.52;
    }
    updaters.push(() => { midGrip(g.position); tmp[2].subVectors(grip('L', tmp[0]), grip('R', tmp[1])); tmp[2].y = 0; orientAlong(g, tmp[2].normalize()); });
    implementAnchor = () => g.position;
  } else if (imp === 'dumbbell' || imp === 'kettlebell') {
    const isKb = imp === 'kettlebell';
    if (two) {
      const o = isKb ? kettlebell(group) : dumbbell(group);
      updaters.push(() => {
        midGrip(o.position);
        if (isKb) {
          const dir = clip.kbDir === 'arm'
            ? tmp[2].subVectors(o.position, tmp[3].addVectors(B.foreL.getWorldPosition(tmp[3]), B.foreR.getWorldPosition(tmp[4])).multiplyScalar(0.5)).normalize()
            : tmp[2].set(0, -1, 0);
          o.quaternion.setFromUnitVectors(tmp[3].set(0, -1, 0), dir);
        } else {
          o.position.y -= 0.10;
          o.quaternion.setFromUnitVectors(V.ax.x, UP);
        }
      });
      implementAnchor = () => o.position;
    } else {
      const objs = ['L', 'R'].map((sfx, i) => {
        const holder = new T.Group(); holder.userData.equip = true;
        B['hand' + sfx].add(holder); attached.push(holder);
        holder.position.set(sfx === 'L' ? GL[0] : -GL[0], GL[1], GL[2]);
        const o = isKb ? kettlebell(holder) : dumbbell(holder);
        if (isKb) o.rotation.y = Math.PI / 2;
        return holder;
      });
      if (isKb) {
        updaters.push(() => {
          for (const h of objs) h.children[0].quaternion.copy(h.getWorldQuaternion(V.q[5]).invert());
        });
      }
      implementAnchor = () => objs[0].getWorldPosition(tmp[4]);
    }
  } else if (imp === 'cable' || imp === 'band' || (imp === 'machine' && clip.cable)) {
    const isBand = imp === 'band';
    const cab = clip.cable || { at: [0, 0.15, 0.9] };
    const anchorPts = { 1: v3(cab.at[0], cab.at[1], cab.at[2]), '-1': v3(cab.both ? -cab.at[0] : cab.at[0], cab.at[1], cab.at[2]) };
    const anchorFor = (s) => anchorPts[s > 0 ? 1 : '-1'];
    const lineMat = isBand ? mats.band : mats.cable;
    const lr = isBand ? 0.009 : 0.0045;
    const columns = cab.both ? [anchorFor(1), anchorFor(-1)] : [anchorFor(1)];
    if (!isBand) {
      for (const a of columns) {
        const top = Math.max(2.15, a.y + 0.15);
        const n0 = group.children.length;
        const hd = Math.hypot(a.x, a.z);
        let px, pz;
        if (hd > 0.75 && Math.abs(a.x) > 0.5) { px = a.x + (a.x / hd) * 0.10; pz = a.z + (a.z / hd) * 0.10; }
        else if (hd > 0.75) { px = a.x + 0.55; pz = a.z + 0.12 * Math.sign(a.z); }
        else { px = a.x + 0.42; pz = a.z + (hd < 0.3 ? 0.42 : 0.12); }
        staticSeg(0.035, mats.frame, v3(px, 0, pz), v3(px, top, pz));
        if (Math.hypot(px - a.x, pz - a.z) > 0.05) {
          if (a.y < 1.2 && hd > 0.75) {
            // tiefe Rolle: kurzer Ausleger auf Rollenhöhe statt Stange von oben (freie Sicht)
            staticSeg(0.025, mats.frame, v3(px, a.y, pz), v3(a.x, a.y, a.z));
          } else {
            staticSeg(0.025, mats.frame, v3(px, top, pz), v3(a.x, top, a.z));
            staticSeg(0.012, mats.frame, v3(a.x, top, a.z), v3(a.x, a.y + 0.04, a.z));
          }
        }
        const ox = px - a.x, oz = pz - a.z, ol = Math.hypot(ox, oz) || 1;
        const stack = mesh(rboxGeo(0.22, 0.5, 0.14, 0.02), mats.plate);
        stack.position.set(px + (ox / ol) * 0.2, 0.28, pz + (oz / ol) * 0.2);
        stack.rotation.y = Math.atan2(ox, oz);
        staticSeg(0.022, mats.frame, v3(px - 0.22, 0.02, pz), v3(px + 0.22, 0.02, pz));
        staticSeg(0.022, mats.frame, v3(px, 0.02, pz - 0.22), v3(px, 0.02, pz + 0.22));
        const pul = mesh(cylGeo(0.045, 0.025, 24), mats.steel); pul.position.copy(a); pul.rotation.z = Math.PI / 2;
        for (let i = n0; i < group.children.length; i++) group.children[i].userData.noBounds = true;
      }
    }
    if (two) {
      const h = new T.Group(); h.userData.equip = true; group.add(h);
      const parts = [];
      if (two === 'bar') { const b = mesh(cylGeo(0.013, 1, 12), mats.metal, h); parts.push(b); }
      const ropeL = two === 'rope' ? segMesh(0.012, mats.plate) : null, ropeR = two === 'rope' ? segMesh(0.012, mats.plate) : null;
      const line = segMesh(lr, lineMat); line.userData.noBounds = true;
      const hdl = two === 'handle' || two === 'vhandle' ? mesh(new T.TorusGeometry(0.05, 0.01, 8, 20), mats.steel, h) : null;
      updaters.push(() => {
        const a = grip('L', tmp[0]), b = grip('R', tmp[1]);
        const m = tmp[2].addVectors(a, b).multiplyScalar(0.5);
        h.position.copy(m);
        if (two === 'bar') { const d = tmp[3].subVectors(a, b); const len = d.length(); orientAlong(h, d.normalize()); parts[0].rotation.z = Math.PI / 2; parts[0].scale.set(1, len + 0.16, 1); }
        let attach = m;
        if (ropeL) {
          const an = anchorFor(1);
          const knot = tmp[3].copy(m).addScaledVector(tmp[4].subVectors(an, m).normalize(), 0.12);
          setSeg(ropeL, a, knot); setSeg(ropeR, b, knot); attach = knot;
        }
        if (hdl) { hdl.lookAt(anchorFor(1)); }
        setSeg(line, attach, anchorFor(1));
      });
      implementAnchor = () => h.position;
    } else {
      const lines = ['L', 'R'].map(() => { const l = segMesh(lr, lineMat); l.userData.noBounds = true; return l; });
      const hdls = ['L', 'R'].map(() => mesh(new T.TorusGeometry(0.045, 0.009, 8, 20), mats.steel));
      const sole = (sfx) => B['foot' + sfx].localToWorld(tmp[3].set(0, -0.08, 0.05));
      updaters.push(() => {
        ['L', 'R'].forEach((sfx, i) => {
          const g = grip(sfx, tmp[0]);
          const s = i === 0 ? 1 : -1;
          const an = isBand && !clip.cable ? tmp[5].copy(sole(sfx)) : anchorFor(s);
          hdls[i].position.copy(g); hdls[i].lookAt(an);
          setSeg(lines[i], g, an);
        });
      });
      implementAnchor = () => hdls[0].position;
    }
  } else if (imp === 'machine') {
    // generischer Maschinenrahmen + Griffe
    const own = clip.def.ownMachine || ['machine_seat', 'leg_press', 'prone_bench', 'thighpad', 'hyper', 'bike', 'rower'].some((f) => fix.has(f));
    if (!own) {
      const n0 = group.children.length;
      const z = Math.min(P.z, B.chest.getWorldPosition(new T.Vector3()).z) - 0.45;
      for (const x of [-0.6, 0.6]) post(x, z, 2.05, 0.035);
      staticSeg(0.035, mats.frame, v3(-0.6, 2.05, z), v3(0.6, 2.05, z));
      staticSeg(0.03, mats.frame, v3(-0.7, 0.025, z), v3(0.7, 0.025, z));
      const stack = mesh(rboxGeo(0.26, 0.7, 0.16, 0.02), mats.plate); stack.position.set(0.85, 0.42, z);
      for (const x of [0.75, 0.95]) post(x, z, 1.4, 0.012);
      for (let i = n0; i < group.children.length; i++) group.children[i].userData.noBounds = true;
      const hd = ['L', 'R'].map(() => mesh(cylGeo(0.017, 0.13, 12), mats.metal));
      const arms = ['L', 'R'].map(() => [segMesh(0.02, mats.frame), segMesh(0.02, mats.frame)]);
      updaters.push(() => {
        ['L', 'R'].forEach((sfx, i) => {
          const g = grip(sfx, tmp[0]);
          const sx = i === 0 ? 1 : -1;
          hd[i].position.copy(g); B['hand' + sfx].getWorldQuaternion(hd[i].quaternion); hd[i].rotateZ(Math.PI / 2);
          const elbowOut = tmp[1].set(sx * 0.6, g.y, g.z);
          setSeg(arms[i][0], g, elbowOut);
          setSeg(arms[i][1], elbowOut, tmp[2].set(sx * 0.6, Math.max(g.y - 0.1, 0.3), z));
        });
      });
    }
  } else if (imp === 'rings' || imp === 'trx') {
    const straps = ['L', 'R'].map(() => segMesh(imp === 'trx' ? 0.012 : 0.008, imp === 'trx' ? mats.plate : mats.cable));
    const rings = ['L', 'R'].map(() => mesh(imp === 'trx' ? cylGeo(0.016, 0.13, 12) : new T.TorusGeometry(0.09, 0.012, 10, 32), mats.plateRim));
    const tops = [gL0, gR0].map((g) => v3(g.x * 0.8, Math.max(g.y + 1.4, 2.6), g.z));
    updaters.push(() => {
      ['L', 'R'].forEach((sfx, i) => {
        const g = grip(sfx, tmp[0]);
        rings[i].position.copy(g); B['hand' + sfx].getWorldQuaternion(rings[i].quaternion);
        if (imp === 'trx') rings[i].rotateZ(Math.PI / 2); else rings[i].rotateY(Math.PI / 2);
        setSeg(straps[i], g, tops[i]);
      });
    });
    staticSeg(0.03, mats.frame, v3(-0.8, 2.62, gL0.z), v3(0.8, 2.62, gL0.z));
    implementAnchor = () => rings[0].position;
  } else if (imp === 'plate') {
    const p = mesh(cylGeo(0.20, 0.04, 36), mats.plate);
    const rim = mesh(new T.TorusGeometry(0.196, 0.007, 8, 40), mats.plateRim);
    updaters.push(() => {
      midGrip(p.position); rim.position.copy(p.position);
      const fwd = tmp[2].set(0, 0, 1).applyQuaternion(B.chest.getWorldQuaternion(V.q[5]));
      p.quaternion.setFromUnitVectors(UP, fwd); rim.quaternion.setFromUnitVectors(V.ax.z, fwd);
    });
    implementAnchor = () => p.position;
  } else if (imp === 'landmine') {
    const c0 = midGrip(new T.Vector3());
    const pivot = v3(0, 0.05, c0.z + 1.5);
    const bar = segMesh(0.022, mats.metal);
    const pl = mesh(cylGeo(0.20, 0.05, 32), mats.plate);
    const base = mesh(cylGeo(0.08, 0.06, 20), mats.frame); base.position.copy(pivot);
    updaters.push(() => {
      const m = midGrip(tmp[2]);
      const d = tmp[3].subVectors(m, pivot).normalize();
      const end = tmp[0].copy(m).addScaledVector(d, -0.2);
      setSeg(bar, pivot, tmp[5].copy(m).addScaledVector(d, 0.05));
      pl.position.copy(end); pl.quaternion.setFromUnitVectors(UP, d);
    });
    implementAnchor = () => pl.position;
  } else if (imp === 'ab_wheel') {
    const w = new T.Group(); w.userData.equip = true; group.add(w);
    const wheel = mesh(cylGeo(0.09, 0.07, 32), mats.plate, w); wheel.rotation.z = Math.PI / 2;
    const ax = mesh(cylGeo(0.013, 0.36, 12), mats.metal, w); ax.rotation.z = Math.PI / 2;
    updaters.push(() => { midGrip(w.position); orientAlong(w, tmp[2].subVectors(grip('L', tmp[0]), grip('R', tmp[1])).normalize()); });
    implementAnchor = () => w.position;
  } else if (imp === 'sled') {
    const s = mesh(rboxGeo(0.6, 0.18, 0.8, 0.03), mats.frame); s.position.set(0, 0.09, 0.9);
    for (const x of [-0.25, 0.25]) staticSeg(0.02, mats.metal, v3(x, 0.18, 0.7), v3(x, 1.1, 0.65));
    implementAnchor = () => s.position;
  }

  // Matte unter Bodenübungen
  if (fix.has('mat')) {
    const box = skinnedBox(rig, new T.Box3(), 7);
    const cx = (box.min.x + box.max.x) / 2, cz = (box.min.z + box.max.z) / 2;
    const alongX = box.max.x - box.min.x > box.max.z - box.min.z;
    const m = mesh(rboxGeo(alongX ? 1.9 : 0.66, 0.012, alongX ? 0.66 : 1.9, 0.005), mats.mat);
    m.position.set(cx, 0.006, cz);
    m.userData.noBounds = true;
  }

  const update = () => { for (const u of updaters) u(); };
  const dispose = () => {
    for (const a of attached) if (a.parent) a.parent.remove(a);
    if (group.parent) group.parent.remove(group);
    for (const g of geos) g.dispose();
  };
  const fallbackAnchor = () => midGrip(tmp[4]);
  return {
    group, update, dispose,
    implementPoint: (out) => out.copy(implementAnchor ? implementAnchor() : fallbackAnchor()),
    hasImplement: !!implementAnchor,
    benchPoint: benchAnchor,
  };
}

/* ------------------------------------------------------------------ *
 * Viewer
 * ------------------------------------------------------------------ */
const ICON_PLAY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.2-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z"/></svg>';
const ICON_PAUSE = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6.5" y="5" width="4" height="14" rx="1.2"/><rect x="13.5" y="5" width="4" height="14" rx="1.2"/></svg>';

function h(tag, cls, attrs, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (attrs) for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
}

export async function createViewer(container, { reducedMotion = false, progress = null } = {}) {
  injectCss();
  const id = ++uid;
  const rm = !!reducedMotion;
  const host = container || document.createElement('div');

  // ---------- DOM ----------
  const root = h('div', 'v3d-root', { tabindex: '0', role: 'group', 'aria-roledescription': '3D-Viewer', 'aria-label': '3D-Übungsansicht', 'aria-describedby': `v3d-help-${id}` });
  const stage = h('div', 'v3d-stage');
  const canvas = h('canvas', 'v3d-canvas', { role: 'img', 'aria-label': '3D-Modell der Übung' });
  const pinLayer = h('div', 'v3d-pins');
  const legend = h('div', 'v3d-legend', { 'aria-hidden': 'true' });
  legend.innerHTML = `<div class="v3d-lrow"><span><i style="background:var(--v3-accent)"></i>Primär</span><span><i style="background:${LEGEND_SEC}"></i>Sekundär</span></div><small>Schematische Darstellung · keine Messung</small>`;
  const card = h('div', 'v3d-card', { role: 'status', 'aria-live': 'polite' });
  card.hidden = true;
  const cardNum = h('span', 'v3d-num'), cardText = h('p');
  const cardX = h('button', 'v3d-x', { type: 'button', 'aria-label': 'Hinweis schließen' }, '×');
  card.append(cardNum, cardText, cardX);
  const caption = h('div', 'v3d-caption', null, 'Körpermodell: MakeHuman (CC0) · Muskelzuordnung schematisch');
  const fallback = h('div', 'v3d-fallback', null, '3D nicht verfügbar – Textanleitung unten');
  fallback.hidden = true;
  stage.append(canvas, pinLayer, legend, fallback, card, caption);
  // Ladebalken in der Bühne; Figur, Legende und Steuerung erscheinen erst, wenn er ganz grün ist
  const prog = progress && progress.el ? progress.mount(stage) : loadingBar(stage, { label: '3D-Modell wird geladen …', overlay: true, creep: false });
  prog.el.classList.add('ldb-overlay');

  const bar = h('div', 'v3d-bar', { role: 'group', 'aria-label': 'Wiedergabe-Steuerung' });
  const row1 = h('div', 'v3d-row'), row2 = h('div', 'v3d-row v3d-row2');
  const playBtn = h('button', 'v3d-btn v3d-play', { type: 'button', 'aria-label': 'Abspielen' });
  playBtn.innerHTML = ICON_PLAY;
  const range = h('input', 'v3d-range', { type: 'range', min: '0', max: '1000', step: '1', value: '0', 'aria-label': 'Bewegungsablauf', 'aria-valuetext': 'Start, 0 %' });
  const phaseEl = h('span', 'v3d-phase', { 'aria-live': 'off' });
  phaseEl.innerHTML = '<b>Start</b>';
  row1.append(playBtn, range, phaseEl);
  const speedGroup = h('div', 'v3d-group', { role: 'group', 'aria-label': 'Geschwindigkeit' });
  const speedBtns = SPEEDS.map((sp) => {
    const label = `${String(sp).replace('.', ',')}×`;
    const b = h('button', 'v3d-btn', { type: 'button', 'aria-pressed': sp === 1 ? 'true' : 'false', 'aria-label': `Geschwindigkeit ${label}` }, label);
    b.addEventListener('click', () => api.setSpeed(sp));
    speedGroup.append(b);
    return b;
  });
  const viewGroup = h('div', 'v3d-group', { role: 'group', 'aria-label': 'Ansicht' });
  for (const [name, label, aria] of [['front', 'Vorne', 'Ansicht von vorne'], ['side', 'Seite', 'Ansicht von der Seite'], ['back', 'Hinten', 'Ansicht von hinten'], ['reset', 'Reset', 'Ansicht zurücksetzen']]) {
    const b = h('button', 'v3d-btn', { type: 'button', 'aria-label': aria }, label);
    b.addEventListener('click', () => api.setView(name));
    viewGroup.append(b);
  }
  row2.append(speedGroup, viewGroup);
  bar.append(row1, row2);
  const help = h('p', 'v3d-sr', { id: `v3d-help-${id}` }, 'Tastatur: Leertaste startet oder pausiert, Pfeiltasten drehen die Ansicht, Plus und Minus zoomen. Hinweise sind auch als Liste unter der Ansicht verfügbar.');
  const pinWrap = h('div', 'v3d-pinwrap');
  pinWrap.hidden = true;
  const pinTitle = h('p', 'v3d-pintitle', { id: `v3d-pins-${id}` }, 'Technik-Hinweise');
  const pinList = h('ol', 'v3d-pinlist', { 'aria-labelledby': `v3d-pins-${id}` });
  pinWrap.append(pinTitle, pinList);
  root.append(stage, bar, help, pinWrap);
  root.classList.add('v3d-wait');
  host.appendChild(root);

  // ---------- Zustand ----------
  const st = { variant: null, clip: null, t: 0, playing: false, speed: 1, pins: [], active: -1, phase: '', disposed: false, lastEmitT: -1 };
  const listeners = { pin: new Set(), time: new Set() };
  const emit = (ev, data) => { for (const cb of listeners[ev] || []) { try { cb(data); } catch (e) { console.error(e); } } };
  const cleanups = [];
  const on = (target, ev, fn, opt) => { target.addEventListener(ev, fn, opt); cleanups.push(() => target.removeEventListener(ev, fn, opt)); };
  let G = null; // WebGL-Kontext-Objekte
  let raf = 0, lastNow = 0, visible = true, poseDirty = true, shadowDirty = true;

  const inRange = (t, a, b) => (a <= b ? t >= a - 1e-6 && t <= b + 1e-6 : t >= a || t <= b);

  function setPlayingUi() {
    playBtn.innerHTML = st.playing ? ICON_PAUSE : ICON_PLAY;
    playBtn.setAttribute('aria-label', st.playing ? 'Pausieren' : 'Abspielen');
  }
  function updateTimeUi(force) {
    const t = st.t;
    const phase = phaseOf(t, st.clip && st.clip.isStatic);
    range.value = String(Math.round(t * 1000));
    range.style.setProperty('--v3d-p', `${(t * 100).toFixed(2)}%`);
    if (phase !== st.phase || force) {
      st.phase = phase;
      phaseEl.innerHTML = `<b>${phase}</b>`;
    }
    if (force || !st.playing) range.setAttribute('aria-valuetext', `${phase}, ${Math.round(t * 100)} %`);
    if (t !== st.lastEmitT) { st.lastEmitT = t; emit('time', { t, phase }); }
  }

  function showCard(i) {
    const p = st.pins[i];
    if (!p) return;
    st.active = i;
    cardNum.textContent = String(i + 1);
    cardText.textContent = p.text;
    card.hidden = false;
    p.dot.classList.add('v3d-active');
    st.pins.forEach((q, j) => { if (j !== i) q.dot.classList.remove('v3d-active'); q.item.setAttribute('aria-current', j === i ? 'true' : 'false'); });
  }
  function hideCard() {
    st.active = -1;
    card.hidden = true;
    for (const q of st.pins) { q.dot.classList.remove('v3d-active'); q.item.setAttribute('aria-current', 'false'); }
  }
  function selectPin(i, fromList) {
    const p = st.pins[i];
    if (!p) return;
    showCard(i);
    if (fromList && !inRange(st.t, p.from, p.to)) {
      let mid = p.from <= p.to ? (p.from + p.to) / 2 : ((p.from + p.to + 1) / 2) % 1;
      api.seek(mid);
    }
    emit('pin', p.src);
    invalidate();
  }
  on(cardX, 'click', () => { hideCard(); invalidate(); });

  function buildPins(variant) {
    pinLayer.textContent = '';
    pinList.textContent = '';
    hideCard();
    const raw = Array.isArray(variant && variant.pins) ? variant.pins : [];
    st.pins = raw.filter((p) => p && typeof p.text === 'string' && p.text.trim()).map((p, i) => {
      const from = Number.isFinite(p.from) ? clamp(p.from, 0, 1) : 0;
      const to = Number.isFinite(p.to) ? clamp(p.to, 0, 1) : 1;
      const dot = h('button', 'v3d-pin', { type: 'button', 'aria-label': `Hinweis ${i + 1}: ${p.text}` });
      dot.append(h('span', null, null, String(i + 1)));
      dot.hidden = true;
      dot.addEventListener('click', (e) => { e.stopPropagation(); selectPin(i, false); });
      pinLayer.append(dot);
      const li = h('li');
      const item = h('button', 'v3d-pinitem', { type: 'button', 'aria-current': 'false' });
      item.append(h('span', 'v3d-num', { 'aria-hidden': 'true' }, String(i + 1)), h('span', null, null, p.text));
      item.addEventListener('click', () => selectPin(i, true));
      li.append(item);
      pinList.append(li);
      return { src: p, anchor: PIN_ANCHORS.includes(p.anchor) ? p.anchor : 'chest', text: p.text, from, to, dot, item };
    });
    pinWrap.hidden = st.pins.length === 0;
  }

  function describe(variant) {
    const m = (variant && variant.muscles) || {};
    const list = (a) => (Array.isArray(a) ? a.map((x) => MUSCLE_DE[x] || x).join(', ') : '');
    const name = (variant && variant.name) || 'Übung';
    canvas.setAttribute('aria-label', `3D-Modell: ${name}. Primär: ${list(m.primary) || '–'}. Sekundär: ${list(m.secondary) || '–'}.`);
    root.setAttribute('aria-label', `3D-Übungsansicht: ${name}`);
  }

  // ---------- WebGL ----------
  function radialTex(stops, size = 512) {
    const c = document.createElement('canvas'); c.width = c.height = size;
    const g = c.getContext('2d');
    const r = size / 2;
    const gr = g.createRadialGradient(r, r, 0, r, r, r);
    for (const [o, col] of stops) gr.addColorStop(o, col);
    g.fillStyle = gr; g.fillRect(0, 0, size, size);
    const t = new T.CanvasTexture(c);
    t.encoding = T.sRGBEncoding;
    return t;
  }

  // Kleine Studio-Umgebung (Verlaufskuppel + Softboxen) → PMREM: Reflexionen für Chrom/Stahl, weiches Umgebungslicht
  function studioEnv(renderer, p) {
    const es = new T.Scene();
    const sg = new T.SphereGeometry(10, 32, 16);
    const pos = sg.attributes.position, cols = new Float32Array(pos.count * 3);
    const top = new T.Color(p.env[0]).convertSRGBToLinear(), mid = new T.Color(p.env[1]).convertSRGBToLinear(), bot = new T.Color(p.env[2]).convertSRGBToLinear();
    const c = new T.Color();
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i) / 10;
      if (y >= 0) c.copy(mid).lerp(top, Math.min(1, y * 1.6)); else c.copy(mid).lerp(bot, Math.min(1, -y * 2.2));
      cols[i * 3] = c.r; cols[i * 3 + 1] = c.g; cols[i * 3 + 2] = c.b;
    }
    sg.setAttribute('color', new T.BufferAttribute(cols, 3));
    const sm = new T.MeshBasicMaterial({ side: T.BackSide, vertexColors: true });
    es.add(new T.Mesh(sg, sm));
    const pg = new T.PlaneGeometry(1, 1);
    const lm = new T.MeshBasicMaterial({ color: new T.Color(1, 1, 1).multiplyScalar(p.env[3]), side: T.DoubleSide });
    for (const [x, y, z, w, hh] of [[-2.6, 3.2, 3.2, 2.4, 1.6], [0, 6, 0, 4, 4], [3.2, 2.2, -3, 1.0, 3.2], [3.4, 1.6, 2.6, 1.2, 1.8]]) {
      const m = new T.Mesh(pg, lm); m.position.set(x, y, z); m.scale.set(w, hh, 1); m.lookAt(0, 1, 0); es.add(m);
    }
    const pm = new T.PMREMGenerator(renderer);
    const rt = pm.fromScene(es, 0.02);
    pm.dispose(); sg.dispose(); sm.dispose(); pg.dispose(); lm.dispose();
    return rt;
  }

  // Weiche Kontaktschatten (Verfahren wie im three.js-Beispiel „shadow contact“): Szene von unten orthografisch in eine
  // Textur rendern – je näher am Boden, desto dunkler, ab H Metern Höhe nichts –, dann horizontal/vertikal weichzeichnen.
  function contactShadows(renderer) {
    const RES = 512, H = 0.55;
    const opts = { minFilter: T.LinearFilter, magFilter: T.LinearFilter, format: T.RGBAFormat };
    const rt = new T.WebGLRenderTarget(RES, RES, opts), rtBlur = new T.WebGLRenderTarget(RES, RES, opts);
    rt.texture.generateMipmaps = false; rtBlur.texture.generateMipmaps = false;
    const group = new T.Group();
    const planeGeo = new T.PlaneGeometry(1, 1).rotateX(Math.PI / 2);
    const plane = new T.Mesh(planeGeo, new T.MeshBasicMaterial({ map: rt.texture, color: '#000000', transparent: true, opacity: 0.6, depthWrite: false, toneMapped: false, dithering: true }));
    plane.scale.y = -1; plane.position.y = 0.002; plane.renderOrder = -1; // Textur-Y ist gespiegelt
    const cam = new T.OrthographicCamera(-0.5, 0.5, 0.5, -0.5, 0, H);
    cam.rotation.x = Math.PI / 2; // schaut nach oben
    group.add(plane, cam);
    const depthMat = new T.MeshDepthMaterial();
    depthMat.onBeforeCompile = (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace('gl_FragColor = vec4( vec3( 1.0 - fragCoordZ ), opacity );',
        'float k = 1.0 - fragCoordZ; gl_FragColor = vec4( vec3( 1.0 ), k * sqrt( k ) );');
    };
    const blurMat = new T.ShaderMaterial({
      uniforms: { tDiffuse: { value: null }, d: { value: new T.Vector2() } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform sampler2D tDiffuse; uniform vec2 d; varying vec2 vUv;
        void main(){ vec4 s = vec4(0.0);
          s += texture2D(tDiffuse, vUv - 4.0 * d) * 0.051; s += texture2D(tDiffuse, vUv - 3.0 * d) * 0.0918;
          s += texture2D(tDiffuse, vUv - 2.0 * d) * 0.12245; s += texture2D(tDiffuse, vUv - d) * 0.1531;
          s += texture2D(tDiffuse, vUv) * 0.1633;
          s += texture2D(tDiffuse, vUv + d) * 0.1531; s += texture2D(tDiffuse, vUv + 2.0 * d) * 0.12245;
          s += texture2D(tDiffuse, vUv + 3.0 * d) * 0.0918; s += texture2D(tDiffuse, vUv + 4.0 * d) * 0.051;
          gl_FragColor = s; }`,
      depthTest: false, depthWrite: false,
    });
    const blurPlane = new T.Mesh(planeGeo, blurMat);
    blurPlane.visible = false;
    group.add(blurPlane);
    const hide = [];
    function blur(amount) {
      blurPlane.visible = true;
      blurMat.uniforms.tDiffuse.value = rt.texture; blurMat.uniforms.d.value.set(amount / RES, 0);
      renderer.setRenderTarget(rtBlur); renderer.render(blurPlane, cam);
      blurMat.uniforms.tDiffuse.value = rtBlur.texture; blurMat.uniforms.d.value.set(0, amount / RES);
      renderer.setRenderTarget(rt); renderer.render(blurPlane, cam);
      blurPlane.visible = false;
    }
    return {
      group, plane, rt, disposables: [rt, rtBlur, planeGeo, plane.material, depthMat, blurMat],
      // Fläche (m) um die Mitte (x, z); Kamera und Ebene decken dieselbe Fläche ab
      fit(x, z, size) {
        group.position.set(x, 0, z);
        plane.scale.set(size, -1, size);
        blurPlane.scale.set(size, 1, size); blurPlane.position.y = H / 2; // füllt die Kamera, sicher zwischen near und far
        cam.left = -size / 2; cam.right = size / 2; cam.top = size / 2; cam.bottom = -size / 2; cam.updateProjectionMatrix();
      },
      render(scene, others) {
        hide.length = 0;
        for (const o of [plane, ...others]) if (o.visible) { o.visible = false; hide.push(o); }
        const clearAlpha = renderer.getClearAlpha(), bg = scene.background;
        scene.background = null;
        scene.overrideMaterial = depthMat;
        renderer.setClearAlpha(0);
        renderer.setRenderTarget(rt); renderer.clear(); renderer.render(scene, cam);
        scene.overrideMaterial = null;
        blur(2.2); blur(0.9);
        renderer.setRenderTarget(null); renderer.setClearAlpha(clearAlpha);
        scene.background = bg;
        for (const o of hide) o.visible = true;
      },
    };
  }

  function initGL(asset) {
    const attrs = { antialias: true, alpha: true, premultipliedAlpha: true, depth: true, stencil: false, powerPreference: 'low-power' };
    let gl = null;
    try { gl = canvas.getContext('webgl2', attrs) || canvas.getContext('webgl', attrs); } catch (_) { gl = null; }
    if (!gl) throw new Error('kein WebGL');
    const renderer = new T.WebGLRenderer({ canvas, context: gl, antialias: true, alpha: true, powerPreference: 'low-power' });
    try {
      if (T.ColorManagement && 'legacyMode' in T.ColorManagement) T.ColorManagement.legacyMode = false;
      renderer.outputEncoding = T.sRGBEncoding;
      renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
      renderer.setClearColor(0xffffff, 0); // transparent: der helle CSS-Verlauf der Bühne ist der Hintergrund
      renderer.toneMapping = T.ACESFilmicToneMapping; // fotografischer Look, weiche Lichter auf der Haut
      renderer.toneMappingExposure = 1.0;
      renderer.shadowMap.enabled = false; // Bodenschatten kommen aus dem Kontaktschatten-Durchgang (contactShadows)
      const scene = new T.Scene();
      const theme = currentTheme(), P = SCENE_THEME[theme];
      const envRT = studioEnv(renderer, P);
      scene.environment = envRT.texture;
      const camera = new T.PerspectiveCamera(30, 1, 0.05, 60);
      const hemi = new T.HemisphereLight('#ffffff', '#cfd8d3', 0.2);
      scene.add(hemi);
      // Licht folgt der Kamera (Figur immer gut ausgeleuchtet)
      const lightRig = new T.Group();
      const key = new T.DirectionalLight('#fff6ec', 0.9); key.position.set(1.7, 3.0, 2.7);
      const rim = new T.DirectionalLight('#f1fff7', 0.75); rim.position.set(-2.3, 2.5, -2.9);
      const fill = new T.DirectionalLight('#ffffff', 0.22); fill.position.set(-2.6, 0.9, 1.9);
      lightRig.add(key, rim, fill);
      scene.add(lightRig);
      // Oberlicht (Helligkeit wie bisher; Schatten auf dem Boden kommen aus dem Kontaktschatten-Durchgang)
      const sun = new T.DirectionalLight('#ffffff', 0.3);
      sun.position.set(0.25, 5, 0.6);
      scene.add(sun, sun.target);
      // Studio-Boden: ruhiger Lichtkegel mit weichem Auslauf; Dithering verhindert Stufen/Ringe im Verlauf
      const fall = [];
      for (let i = 0; i <= 16; i++) { const x = i / 16, a = 1 - x * x * (3 - 2 * x); fall.push([x, `rgba(255,255,255,${(a * a * 0.92 + a * 0.08).toFixed(3)})`]); }
      const floorTex = radialTex(fall);
      const floorGeo = new T.CircleGeometry(4.5, 96);
      const floor = new T.Mesh(floorGeo, new T.MeshBasicMaterial({ map: floorTex, transparent: true, depthWrite: false, toneMapped: false, dithering: true }));
      floor.rotation.x = -Math.PI / 2; floor.renderOrder = -3;
      // Kontaktschatten: Tiefe von unten (nur bis ~0,55 m über dem Boden), zweifach weichgezeichnet
      const contact = contactShadows(renderer);
      const recv = contact.plane;
      const shadowTex = radialTex([[0, 'rgba(255,255,255,1)'], [0.5, 'rgba(255,255,255,.45)'], [1, 'rgba(255,255,255,0)']]);
      const shGeo = new T.PlaneGeometry(1, 1);
      const shadow = new T.Mesh(shGeo, new T.MeshBasicMaterial({ color: '#30403a', map: shadowTex, transparent: true, opacity: 0.16, depthWrite: false, dithering: true }));
      shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.0015; shadow.renderOrder = -2;
      scene.add(floor, contact.group, shadow);
      const mats = makeMaterials();
      const rig = buildBody(asset);
      scene.add(rig.root);
      const extra = [floorTex, shadowTex, floorGeo, shGeo, floor.material, shadow.material, ...contact.disposables];
      const g = {
        renderer, scene, camera, lightRig, sun, recv, shadow, contact, mats, rig, extra, equip: null, w: 0, h: 0, lost: false,
        envRT, theme, hemi, key, rim, fill, floor,
        ray: new T.Raycaster(), hits: [], v: [new T.Vector3(), new T.Vector3(), new T.Vector3(), new T.Vector3()],
        mus: { prim: [], sec: [], rgb: [0, 0, 0], c0: null, c1: null, c2: null },
      };
      setSceneTheme(g, P);
      return g;
    } catch (e) {
      renderer.dispose();
      if (renderer.forceContextLoss) renderer.forceContextLoss();
      throw e;
    }
  }

  // Thema auf Lichter, Boden, Schatten, Geräte und Kleidung anwenden (nur Parameter, kein Neuaufbau)
  function setSceneTheme(g, p) {
    g.hemi.color.set(p.hemi[0]); g.hemi.groundColor.set(p.hemi[1]); g.hemi.intensity = p.hemi[2];
    g.key.color.set(p.key[0]); g.key.intensity = p.key[1];
    g.rim.color.set(p.rim[0]); g.rim.intensity = p.rim[1];
    g.fill.color.set(p.fill[0]); g.fill.intensity = p.fill[1];
    g.sun.intensity = p.sun;
    g.floor.material.color.set(p.floor[0]); g.floor.material.opacity = p.floor[1];
    g.recv.material.color.set(p.recv[0]); g.recv.material.opacity = p.recv[1]; // Kontaktschatten
    g.shadow.material.color.set(p.blob[0]); g.shadow.material.opacity = p.blob[1];
    for (const k in g.mats) { const m = g.mats[k]; if (m.userData.base) m.color.set(p.mats[k] || m.userData.base); }
    g.rig.human.material.envMapIntensity = p.envI;
    g.rig.human.setTheme(g.theme);
  }
  // Live-Wechsel (Ereignis 'strivon:theme'): Umgebung neu (alte freigeben), Rest per setSceneTheme
  function applyTheme(name) {
    if (!G || st.disposed || G.theme === name || !SCENE_THEME[name]) return;
    G.theme = name;
    const p = SCENE_THEME[name];
    const rt = studioEnv(G.renderer, p);
    G.scene.environment = rt.texture;
    G.envRT.dispose();
    G.envRT = rt;
    setSceneTheme(G, p);
    invalidate();
  }
  cleanups.push(onThemeChange(applyTheme));

  let failText = '';
  try {
    // Echte Schritte: three.js (nicht messbar, ~40 %) → Körpermodell (empfangene Bytes, bis 85 %) → WebGL (90 %)
    if (!window.THREE) prog.creep(0.4, 2500);
    await loadThree();
    T = window.THREE;
    initTemps();
    prog.set(0.4).creep(0.46, 1500); // bis die ersten Bytes des Modells eintreffen
    let asset = null;
    try { asset = await loadHumanAsset((f) => prog.set(0.4 + 0.45 * f)); } catch (e) { failText = '3D-Modell konnte nicht geladen werden – Textanleitung unten'; throw e; }
    if (st.disposed) throw new Error('verworfen');
    prog.set(0.85);
    G = initGL(asset);
    prog.set(0.9);
    G.mus.c0 = rgbLinear(T, HUMAN_COLORS.primary);
    G.mus.c1 = rgbLinear(T, HUMAN_COLORS.primaryHi);
    G.mus.c2 = rgbLinear(T, HUMAN_COLORS.secondary);
  } catch (e) {
    if (!st.disposed) console.warn('[viewer3d] 3D nicht verfügbar:', e && e.message ? e.message : e);
    G = null;
  }
  if (!G) {
    // Ehrlich: Balken bleibt stehen und nennt den Grund; die Textanleitung unten bleibt vollständig
    fallback.textContent = '';
    if (st.disposed) prog.remove(); else prog.fail(failText || '3D nicht verfügbar – Textanleitung unten');
    root.classList.remove('v3d-wait');
    fallback.hidden = false;
    canvas.hidden = true;
    legend.hidden = true;
    caption.hidden = true;
    bar.hidden = true;
  }

  // ---------- Kamera ----------
  const cam = { az: 35 * DEG, el: 8 * DEG, r: 3.5, tx: 0, ty: 0.9, tz: 0 };
  const goal = { ...cam };
  const bounds = { cx: 0, cy: 0.9, cz: 0, R: 1, box: [-0.4, 0, -0.3, 0.4, 1.8, 0.3], fitR: 3.5, rMin: 1.1, rMax: 7 };
  let userZoomed = false;

  function clampCam(c) {
    let ox = c.tx - bounds.cx, oy = c.ty - bounds.cy, oz = c.tz - bounds.cz;
    const off = Math.hypot(ox, oy, oz), maxOff = bounds.R * 0.55;
    if (off > maxOff) {
      const k = maxOff / off; ox *= k; oy *= k; oz *= k;
      c.tx = bounds.cx + ox; c.ty = bounds.cy + oy; c.tz = bounds.cz + oz;
    }
    c.r = clamp(c.r, bounds.rMin + Math.min(off, maxOff), bounds.rMax);
    c.el = clamp(c.el, -0.15, 1.45);
    const minEl = Math.asin(clamp((0.08 - c.ty) / c.r, -1, 1));
    if (c.el < minEl) c.el = minEl;
  }
  function applyCamera() {
    clampCam(cam);
    const ce = Math.cos(cam.el);
    G.camera.position.set(cam.tx + cam.r * Math.sin(cam.az) * ce, cam.ty + cam.r * Math.sin(cam.el), cam.tz + cam.r * Math.cos(cam.az) * ce);
    G.camera.lookAt(cam.tx, cam.ty, cam.tz);
    G.lightRig.rotation.y = cam.az;
  }
  function stepCam(dt) {
    clampCam(goal);
    const keys = ['az', 'el', 'r', 'tx', 'ty', 'tz'];
    if (rm) { for (const k of keys) cam[k] = goal[k]; return false; }
    const f = 1 - Math.exp(-dt * 9);
    let moving = false;
    for (const k of keys) {
      const d = goal[k] - cam[k];
      if (Math.abs(d) > 1e-4) { cam[k] += d * f; moving = true; } else cam[k] = goal[k];
    }
    return moving;
  }
  function direct(fn) { fn(cam); clampCam(cam); for (const k of Object.keys(cam)) goal[k] = cam[k]; }
  function setGoalView(az, el) {
    let a = az * DEG;
    while (a - cam.az > Math.PI) a -= 2 * Math.PI;
    while (a - cam.az < -Math.PI) a += 2 * Math.PI;
    goal.az = a; goal.el = el * DEG;
  }
  // Abstand, bei dem die Bounding-Box aus Blickrichtung (az, el) knapp ins Bild passt
  function fitFor(az, el) {
    const vf = G.camera.fov * DEG;
    const tv = Math.tan(vf / 2), th = tv * G.camera.aspect;
    const ca = Math.cos(az), sa = Math.sin(az), ce = Math.cos(el), se = Math.sin(el);
    const b = bounds.box;
    let d = 0;
    for (let i = 0; i < 8; i++) {
      const x = (i & 1 ? b[3] : b[0]) - bounds.cx, y = (i & 2 ? b[4] : b[1]) - bounds.cy, z = (i & 4 ? b[5] : b[2]) - bounds.cz;
      const rx = x * ca - z * sa;
      const uy = -x * se * sa + y * ce - z * se * ca;
      const bz = x * sa * ce + y * se + z * ca * ce;
      d = Math.max(d, bz + Math.abs(rx) / th, bz + Math.abs(uy) / tv);
    }
    return Math.max(d * 1.06, bounds.R + 0.15);
  }
  function updateFit() {
    if (!G) return;
    bounds.fitR = fitFor(goal.az, goal.el);
    bounds.rMin = bounds.R + 0.12;
    bounds.rMax = Math.max(fitFor(0, 0.2) * 2, fitFor(Math.PI / 2, 0.2) * 2, bounds.rMin + 1);
    if (!userZoomed) goal.r = bounds.fitR;
  }
  function resetView(immediate) {
    userZoomed = false;
    const v = st.clip ? st.clip.view : [35, 8];
    setGoalView(v[0], v[1]);
    goal.tx = bounds.cx; goal.ty = bounds.cy; goal.tz = bounds.cz;
    updateFit();
    goal.r = bounds.fitR;
    if (immediate) for (const k of Object.keys(goal)) cam[k] = goal[k];
  }

  function poseAt(t) {
    applyPose(G.rig, sampleClip(st.clip, t));
    if (G.equip) G.equip.update();
  }
  function computeBounds() {
    const box = new T.Box3(), tb = new T.Box3();
    const add = (o) => {
      if (!o.isMesh || o.userData.noBounds || !o.geometry) return;
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      tb.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld);
      box.union(tb);
    };
    const n = st.clip.cyclic ? 8 : 7;
    for (let i = 0; i < n; i++) {
      poseAt(st.clip.cyclic ? i / n : (i / (n - 1)) * 0.5);
      G.rig.root.updateMatrixWorld(true);
      G.equip.group.updateMatrixWorld(true);
      skinnedBox(G.rig, box, 23);
      G.rig.root.traverse(add); // an Knochen befestigte Geräteteile
      G.equip.group.traverse(add);
    }
    const c = box.getCenter(new T.Vector3());
    const R = Math.max(0.5, box.getBoundingSphere(new T.Sphere()).radius);
    bounds.cx = c.x; bounds.cy = c.y; bounds.cz = c.z; bounds.R = R;
    bounds.box = [box.min.x - 0.03, box.min.y - 0.02, box.min.z - 0.03, box.max.x + 0.03, box.max.y + 0.03, box.max.z + 0.03];
    const sx = box.max.x - box.min.x + 0.4, sz = box.max.z - box.min.z + 0.4;
    G.shadow.scale.set(sx, sz, 1);
    G.shadow.position.set(c.x, 0.0015, c.z);
    // Kontaktschatten-Fläche auf Figur + Geräte (Grundfläche) zuschneiden
    const ext = Math.max(box.max.x - box.min.x, box.max.z - box.min.z) * 0.5 + 0.45;
    G.sun.target.position.set(c.x, 0, c.z);
    G.sun.position.set(c.x + 0.25, 5, c.z + 0.6);
    G.contact.fit(c.x, c.z, ext * 2);
    poseAt(st.t);
    shadowDirty = true;
  }

  // Muskeln über Shader-Uniforms einfärben (primär grün, sekundär türkis)
  function updateMuscles() {
    if (!G) return;
    const m = (st.variant && st.variant.muscles) || {};
    const prim = Array.isArray(m.primary) ? m.primary : [];
    const sec = Array.isArray(m.secondary) ? m.secondary : [];
    const hu = G.rig.human;
    hu.clearMuscles();
    G.mus.prim = prim.filter((x) => hu.regionIds[x]);
    G.mus.sec = sec.filter((x) => hu.regionIds[x] && !prim.includes(x));
    for (const x of G.mus.sec) hu.setMuscle(x, G.mus.c2, 0.62);
    tintMuscles();
  }
  // primäre Muskeln: leichtes Aufleuchten in der Kontraktion (aus bei reduzierter Bewegung)
  function tintMuscles() {
    const M = G.mus;
    if (!M.prim.length) return;
    let u = 0.55;
    if (!rm && st.clip && !st.clip.isStatic && !st.clip.cyclic) u = ease(st.t < 0.5 ? st.t * 2 : 2 - st.t * 2);
    for (let k = 0; k < 3; k++) M.rgb[k] = M.c0[k] + (M.c1[k] - M.c0[k]) * u;
    const inten = 0.88 + 0.22 * u;
    for (const x of M.prim) G.rig.human.setMuscle(x, M.rgb, inten);
  }

  // ---------- Pins ----------
  const camWorld = () => G.camera.position;
  function anchorPoint(name, out) {
    if (name === 'implement') return G.equip ? G.equip.implementPoint(out) : null;
    if (name === 'bench') {
      if (G.equip && G.equip.benchPoint) return out.copy(G.equip.benchPoint);
      name = 'pelvis';
    }
    const AN = G.rig.anchors;
    const def = AN[name] || AN.chest;
    const B = G.rig.bones;
    if (def[2]) {
      const a = B[def[0] + 'L'].localToWorld(out.set(def[1][0], def[1][1], def[1][2]));
      const b = B[def[0] + 'R'].localToWorld(G.v[3].set(-def[1][0], def[1][1], def[1][2]));
      return a.distanceToSquared(camWorld()) <= b.distanceToSquared(camWorld()) ? a : out.copy(b);
    }
    return B[def[0]].localToWorld(out.set(def[1][0], def[1][1], def[1][2]));
  }
  function updatePins() {
    if (!st.pins.length || !G) return;
    const w = G.w, hh = G.h;
    const seen = {};
    for (const p of st.pins) {
      if (!inRange(st.t, p.from, p.to)) { if (!p.dot.hidden) p.dot.hidden = true; continue; }
      const pt = anchorPoint(p.anchor, G.v[0]);
      if (!pt) { p.dot.hidden = true; continue; }
      const ndc = G.v[1].copy(pt).project(G.camera);
      if (ndc.z > 1 || Math.abs(ndc.x) > 1.02 || Math.abs(ndc.y) > 1.02) { p.dot.hidden = true; continue; }
      const k = seen[p.anchor] = (seen[p.anchor] || 0) + 1;
      const x = (ndc.x * 0.5 + 0.5) * w + (k - 1) * 22, y = (-ndc.y * 0.5 + 0.5) * hh;
      p.dot.hidden = false;
      p.dot.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`;
      const cp = camWorld();
      const dir = G.v[2].subVectors(pt, cp);
      const dist = dir.length();
      dir.divideScalar(dist || 1);
      G.ray.set(cp, dir); G.ray.near = 0; G.ray.far = dist;
      const hits = G.hits; hits.length = 0;
      G.ray.intersectObjects(G.rig.meshes, false, hits);
      p.dot.classList.toggle('v3d-behind', hits.length > 0 && hits[0].distance < dist - 0.06);
    }
  }

  // ---------- Loop ----------
  function schedule() {
    if (!raf && G && visible && !document.hidden && !st.disposed) raf = requestAnimationFrame(frame);
  }
  // Erstes Bild steht: Balken auf 100 %, erst dann Figur, Legende und Steuerung zeigen
  let waiting = true;
  function reveal() {
    waiting = false;
    prog.done().then(() => { if (!st.disposed) root.classList.remove('v3d-wait'); });
  }
  function invalidate() { schedule(); }
  function frame(now) {
    raf = 0;
    if (st.disposed || !G) return;
    const dt = lastNow ? Math.min(0.1, (now - lastNow) / 1000) : 0;
    lastNow = now;
    let again = false;
    if (st.playing && st.clip) {
      st.t = (st.t + (dt * st.speed) / st.clip.dur) % 1;
      poseDirty = true; again = true;
    }
    if (stepCam(dt)) again = true;
    if (poseDirty && st.clip) { poseAt(st.t); tintMuscles(); poseDirty = false; updateTimeUi(false); shadowDirty = true; }
    applyCamera();
    if (!G.lost) {
      if (shadowDirty) { G.contact.render(G.scene, [G.floor, G.shadow]); shadowDirty = false; }
      G.renderer.render(G.scene, G.camera);
      if (waiting && st.clip) reveal();
    }
    updatePins();
    if (again) schedule(); else lastNow = 0;
  }
  function resize() {
    if (!G) return;
    const w = Math.max(1, stage.clientWidth), hh = Math.max(1, stage.clientHeight);
    if (w === G.w && hh === G.h) return;
    G.w = w; G.h = hh;
    G.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    G.renderer.setSize(w, hh, false);
    G.camera.aspect = w / hh;
    G.camera.updateProjectionMatrix();
    updateFit();
    if (rm || !st.clip) for (const k of Object.keys(goal)) cam[k] = goal[k];
    invalidate();
  }

  // ---------- Eingabe ----------
  const ptrs = new Map();
  let down = null;
  function orbit(dx, dy) { direct((c) => { c.az -= dx * 0.009; c.el += dy * 0.007; }); }
  function pan(dx, dy) {
    direct((c) => {
      const s = (2 * c.r * Math.tan((G.camera.fov * DEG) / 2)) / Math.max(1, G.h);
      const ca = Math.cos(c.az), sa = Math.sin(c.az), se = Math.sin(c.el), ce = Math.cos(c.el);
      c.tx += -ca * dx * s + -se * sa * dy * s;
      c.ty += ce * dy * s;
      c.tz += sa * dx * s + -se * ca * dy * s;
    });
  }
  function zoomBy(k) { userZoomed = true; direct((c) => { c.r *= k; }); }
  if (G) {
    on(canvas, 'pointerdown', (e) => {
      if (e.button !== undefined && e.button > 2) return;
      try { canvas.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
      ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
      down = { x: e.clientX, y: e.clientY, moved: false, multi: ptrs.size > 1 || (down && down.multi) };
      canvas.classList.add('v3d-drag');
      if (document.activeElement !== root) root.focus({ preventScroll: true });
      e.preventDefault();
    });
    on(canvas, 'pointermove', (e) => {
      const p = ptrs.get(e.pointerId);
      if (!p) return;
      if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) down.moved = true;
      if (ptrs.size === 1) {
        const dx = e.clientX - p.x, dy = e.clientY - p.y;
        p.x = e.clientX; p.y = e.clientY;
        if (e.shiftKey || (e.buttons & 6)) pan(dx, dy); else orbit(dx, dy);
      } else if (ptrs.size >= 2) {
        const [a, b] = [...ptrs.values()];
        const d0 = Math.hypot(a.x - b.x, a.y - b.y), mx0 = (a.x + b.x) / 2, my0 = (a.y + b.y) / 2;
        p.x = e.clientX; p.y = e.clientY;
        const d1 = Math.hypot(a.x - b.x, a.y - b.y), mx1 = (a.x + b.x) / 2, my1 = (a.y + b.y) / 2;
        if (d0 > 2 && d1 > 2) zoomBy(d0 / d1);
        pan(mx1 - mx0, my1 - my0);
      }
      invalidate();
    });
    const end = (e) => {
      if (!ptrs.has(e.pointerId)) return;
      ptrs.delete(e.pointerId);
      if (!ptrs.size) {
        canvas.classList.remove('v3d-drag');
        if (down && !down.moved && !down.multi && st.active >= 0) { hideCard(); invalidate(); }
        down = null;
      }
    };
    on(canvas, 'pointerup', end);
    on(canvas, 'pointercancel', end);
    on(canvas, 'contextmenu', (e) => e.preventDefault());
    on(canvas, 'wheel', (e) => {
      e.preventDefault();
      const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      zoomBy(Math.exp(clamp(dy, -200, 200) * 0.0015));
      invalidate();
    }, { passive: false });
    on(canvas, 'webglcontextlost', (e) => { e.preventDefault(); if (G) G.lost = true; });
    on(canvas, 'webglcontextrestored', () => { if (G) { G.lost = false; poseDirty = true; invalidate(); } });
  }
  on(root, 'keydown', (e) => {
    const tgt = e.target;
    const onRange = tgt === range;
    const onButton = tgt && tgt.tagName === 'BUTTON';
    if ((e.key === ' ' || e.key === 'Spacebar') && !onButton && !onRange) { e.preventDefault(); toggle(); return; }
    if (e.key === 'Escape' && st.active >= 0) { hideCard(); invalidate(); return; }
    if (onRange || !G) return;
    let handled = true;
    switch (e.key) {
      case 'ArrowLeft': goal.az -= 15 * DEG; break;
      case 'ArrowRight': goal.az += 15 * DEG; break;
      case 'ArrowUp': goal.el += 10 * DEG; break;
      case 'ArrowDown': goal.el -= 10 * DEG; break;
      case '+': case '=': case 'Add': userZoomed = true; goal.r *= 0.85; break;
      case '-': case '_': case 'Subtract': userZoomed = true; goal.r /= 0.85; break;
      default: handled = false;
    }
    if (handled) { e.preventDefault(); invalidate(); }
  });
  function toggle() { if (st.playing) api.pause(); else api.play(); }
  on(playBtn, 'click', toggle);
  on(range, 'input', () => {
    if (st.playing) { st.playing = false; setPlayingUi(); }
    api.seek(Number(range.value) / 1000);
  });
  on(document, 'visibilitychange', () => { lastNow = 0; if (!document.hidden) invalidate(); });
  let io = null, ro = null;
  if (typeof IntersectionObserver !== 'undefined') {
    io = new IntersectionObserver((ents) => {
      for (const en of ents) visible = en.isIntersecting;
      lastNow = 0;
      if (visible) invalidate();
    });
    io.observe(root);
  }
  if (typeof ResizeObserver !== 'undefined') { ro = new ResizeObserver(() => resize()); ro.observe(stage); }
  else on(window, 'resize', resize);

  // ---------- API ----------
  function doLoad(variant) {
    st.variant = variant && typeof variant === 'object' ? variant : {};
    st.clip = compileClip(st.variant);
    describe(st.variant);
    buildPins(st.variant);
    st.t = 0;
    if (G) {
      if (G.equip) { G.equip.dispose(); G.equip = null; }
      updateMuscles();
      poseAt(0);
      G.equip = createEquipment(G.rig, st.clip, G.mats, st.variant);
      G.scene.add(G.equip.group);
      G.equip.update();
      G.rig.gripDef = st.clip.handGrip;
      const cast = (o) => { if (o.isMesh && o.material && o.material.visible !== false) o.castShadow = true; };
      G.equip.group.traverse(cast);
      G.rig.root.traverse(cast);
      computeBounds();
      resize();
      resetView(true);
    }
    st.playing = !rm;
    setPlayingUi();
    poseDirty = true;
    updateTimeUi(true);
    invalidate();
  }

  const api = {
    load(variant) {
      if (st.disposed) return;
      try { doLoad(variant); } catch (e) { console.error('[viewer3d] Laden fehlgeschlagen', e); }
    },
    play() {
      if (st.disposed) return;
      st.playing = true; setPlayingUi(); lastNow = 0; invalidate();
    },
    pause() {
      if (st.disposed) return;
      st.playing = false; setPlayingUi(); updateTimeUi(true); invalidate();
    },
    setSpeed(x) {
      const v = Number(x);
      if (!(v > 0) || st.disposed) return;
      st.speed = clamp(v, 0.1, 4);
      speedBtns.forEach((b, i) => b.setAttribute('aria-pressed', SPEEDS[i] === st.speed ? 'true' : 'false'));
    },
    seek(t) {
      const v = Number(t);
      if (!Number.isFinite(v) || st.disposed) return;
      st.t = v >= 1 ? 0.9999 : Math.max(0, v);
      poseDirty = true;
      updateTimeUi(true);
      invalidate();
    },
    setView(name) {
      if (st.disposed || !G) return;
      if (name === 'reset') resetView(rm);
      else if (VIEW_ANGLES[name]) {
        setGoalView(...VIEW_ANGLES[name]);
        goal.tx = bounds.cx; goal.ty = bounds.cy; goal.tz = bounds.cz;
        userZoomed = false;
        updateFit();
        if (rm) for (const k of Object.keys(goal)) cam[k] = goal[k];
      }
      invalidate();
    },
    on(ev, cb) {
      if (!listeners[ev] || typeof cb !== 'function') return () => {};
      listeners[ev].add(cb);
      return () => listeners[ev].delete(cb);
    },
    off(ev, cb) { if (listeners[ev]) listeners[ev].delete(cb); },
    dispose() {
      if (st.disposed) return;
      st.disposed = true;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      for (const c of cleanups) { try { c(); } catch (_) { /* ignore */ } }
      if (io) io.disconnect();
      if (ro) ro.disconnect();
      if (G) {
        // GPU-Freigabe erst nach dem Seitenwechsel (forceContextLoss blockiert sonst den Wechsel spürbar)
        const R = G;
        (window.requestIdleCallback || setTimeout)(() => {
          try {
            if (R.equip) R.equip.dispose();
            R.rig.human.dispose();
            for (const g of R.rig.geos) g.dispose();
            for (const m of R.rig.mats) m.dispose();
            for (const m of Object.values(R.mats)) m.dispose();
            for (const x of R.extra) x.dispose();
            R.envRT.dispose();
            R.renderer.dispose();
            if (R.renderer.forceContextLoss) R.renderer.forceContextLoss();
          } catch (e) { /* ignore */ }
        });
        G = null;
      }
      listeners.pin.clear(); listeners.time.clear();
      prog.remove();
      root.remove();
    },
  };

  if (G) resize();
  setPlayingUi();
  return api;
}

export default createViewer;
