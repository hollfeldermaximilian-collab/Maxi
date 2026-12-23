// STRIVON-Sticker: selbst gezeichnete SVGs (keine Fremd-Grafiken). Bewegung kommt aus css/chatmedien.css (Klassen stk-*),
// respektiert „Bewegung reduzieren“. Als Bild (Foto-Editor) wird das erste Standbild gezeichnet.
import { STICKER, STICKER_NAMEN } from '../core/chatmedien.js';

const D = '#0A0A0B', W = '#FFFFFF', S = `stroke="${D}" stroke-width="5" stroke-linejoin="round" stroke-linecap="round"`;
const stern = (cx, cy, ro, ri, n) => Array.from({ length: n * 2 }, (_, i) => {
  const r = i % 2 ? ri : ro, a = Math.PI / n * i - Math.PI / 2;
  return `${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`;
}).join(' ');
const funken = (pts, cls = 'stk-spark') => `<g class="${cls}" stroke="${D}" stroke-width="5" stroke-linecap="round">${pts.map(([a, b, c, d]) => `<path d="M${a} ${b}L${c} ${d}"/>`).join('')}</g>`;

const ART = {
  hantel: `<g class="stk-lift"><rect x="22" y="55" width="76" height="10" rx="5" fill="${D}"/>
    <rect x="12" y="36" width="14" height="48" rx="5" fill="#22C55E" ${S}/><rect x="27" y="43" width="11" height="34" rx="4" fill="${W}" ${S}/>
    <rect x="94" y="36" width="14" height="48" rx="5" fill="#22C55E" ${S}/><rect x="82" y="43" width="11" height="34" rx="4" fill="${W}" ${S}/></g>
    ${funken([[40, 100, 48, 100], [56, 104, 64, 104], [72, 100, 80, 100]], 'stk-fade')}`,
  bizeps: `<g class="stk-flex"><path d="M16 96c0-18 14-30 32-30 4-14 18-18 24-6l2-22c-2-10 6-18 16-16 10 2 13 12 9 20l-9 10 2 38c0 8-6 12-14 12H26c-6 0-10-2-10-6z" fill="#F59E0B" ${S}/>
    <path d="M38 86c8-5 20-5 28 0" fill="none" ${S}/></g>${funken([[52, 30, 46, 20], [64, 26, 64, 14], [36, 40, 26, 34]])}`,
  feuer: `<g class="stk-flick"><path d="M60 10c6 22 32 32 32 62 0 20-14 36-32 36S28 94 28 74c0-16 10-24 14-36 4 12 10 16 14 16-2-14-1-30 4-44z" fill="#F97316" ${S}/>
    <path d="M60 58c4 12 16 16 14 30-1 9-7 14-14 14-8 0-14-6-14-14 0-10 8-14 14-30z" fill="#FACC15" stroke="${D}" stroke-width="4" stroke-linejoin="round"/></g>`,
  rekord: `<polygon class="stk-spin" points="${stern(60, 60, 54, 42, 14)}" fill="#FACC15" ${S}/><circle cx="60" cy="60" r="31" fill="${D}"/>
    <text x="60" y="71" text-anchor="middle" font-family="system-ui,-apple-system,sans-serif" font-weight="900" font-size="30" fill="${W}">PR</text>`,
  puls: `<path class="stk-beat" d="M60 100C30 80 12 64 12 44 12 29 24 18 38 18c10 0 17 6 22 14 5-8 12-14 22-14 14 0 26 11 26 26 0 20-18 36-48 56z" fill="#EF4444" ${S}/>
    <path class="stk-ecg" d="M22 56h18l8-14 9 28 8-20 6 6h26" fill="none" stroke="${W}" stroke-width="6" stroke-linejoin="round" stroke-linecap="round" pathLength="100"/>`,
  wasser: `<g class="stk-bob"><path d="M60 12c14 22 32 40 32 62 0 18-14 32-32 32S28 92 28 74c0-22 18-40 32-62z" fill="#38BDF8" ${S}/>
    <path d="M44 74c0 10 6 18 15 20" fill="none" stroke="${W}" stroke-width="6" stroke-linecap="round"/></g>
    <g class="stk-fade" fill="#38BDF8" ${S}><circle cx="100" cy="34" r="6"/><circle cx="18" cy="48" r="5"/></g>`,
  schuh: `${funken([[4, 54, 18, 54], [2, 68, 16, 68], [8, 82, 20, 82]], 'stk-dash')}<g class="stk-run"><path d="M24 80l8-32c2-6 9-7 13-3l14 13c6 5 16 5 26 7 14 2 21 8 21 15v6H24z" fill="${W}" ${S}/>
    <rect x="20" y="84" width="88" height="12" rx="6" fill="#22C55E" ${S}/><path d="M46 56l8-6M54 62l8-6M64 66l6-6" ${S}/></g>`,
  muskelkater: `<circle cx="58" cy="64" r="42" fill="#FDE68A" ${S}/><path d="M36 54l10 6-10 6M80 54l-10 6 10 6" fill="none" ${S}/>
    <path d="M40 86c6-6 12 6 18 0s12 6 18 0" fill="none" ${S}/><path class="stk-drop" d="M100 14c6 10 10 15 10 20a10 10 0 0 1-20 0c0-5 4-10 10-20z" fill="#38BDF8" stroke="${D}" stroke-width="4" stroke-linejoin="round"/>`,
  highfive: `${funken([[22, 30, 14, 22], [18, 44, 6, 42], [98, 30, 106, 22], [102, 44, 114, 42]])}<g class="stk-wave">
    <rect x="34" y="24" width="12" height="44" rx="6" fill="${W}" ${S}/><rect x="48" y="16" width="12" height="48" rx="6" fill="${W}" ${S}/>
    <rect x="62" y="18" width="12" height="46" rx="6" fill="${W}" ${S}/><rect x="76" y="28" width="12" height="38" rx="6" fill="${W}" ${S}/>
    <rect x="18" y="58" width="12" height="32" rx="6" fill="${W}" ${S} transform="rotate(-38 24 74)"/>
    <path d="M32 60h58v18c0 14-10 26-26 26h-6c-14 0-26-12-26-26z" fill="${W}" ${S}/></g>`,
  stoppuhr: `<rect x="50" y="10" width="20" height="12" rx="4" fill="${D}"/><path d="M92 30l8-8" ${S}/><circle cx="60" cy="66" r="40" fill="${W}" ${S}/>
    <g stroke="${D}" stroke-width="4" stroke-linecap="round"><path d="M60 32v6M60 94v6M26 66h6M88 66h6"/></g>
    <path class="stk-tick" d="M60 66V40" stroke="#EF4444" stroke-width="6" stroke-linecap="round"/><circle cx="60" cy="66" r="5" fill="${D}"/>`,
  power: `<circle cx="60" cy="60" r="50" fill="${D}"/><polygon class="stk-flash" points="68,14 32,66 56,66 48,106 90,50 64,50 76,14" fill="#FACC15" stroke="${W}" stroke-width="4" stroke-linejoin="round"/>`,
  ruhetag: `<path d="M72 18a44 44 0 1 0 34 64 36 36 0 1 1-34-64z" fill="#A5B4FC" ${S}/>
    <g class="stk-float" font-family="system-ui,-apple-system,sans-serif" font-weight="900" fill="${D}"><text x="78" y="44" font-size="18">z</text><text x="90" y="30" font-size="14">z</text><text x="100" y="18" font-size="11">z</text></g>`,
  ziel: `<circle cx="56" cy="64" r="44" fill="${W}" ${S}/><circle cx="56" cy="64" r="31" fill="#EF4444" ${S}/><circle cx="56" cy="64" r="18" fill="${W}" ${S}/><circle cx="56" cy="64" r="6" fill="#EF4444"/>
    <g class="stk-hit"><path d="M58 62l44-44" ${S}/><path d="M96 10l6 8 8 6-10 4-8-8z" fill="#22C55E" ${S}/></g>`,
  shaker: `<g class="stk-shake"><rect x="52" y="10" width="16" height="14" rx="4" fill="${D}"/><rect x="34" y="22" width="52" height="18" rx="6" fill="${D}"/>
    <rect x="38" y="38" width="44" height="70" rx="10" fill="${W}" ${S}/><rect x="43" y="62" width="34" height="40" rx="6" fill="#B45309"/>
    <text x="60" y="88" text-anchor="middle" font-family="system-ui,-apple-system,sans-serif" font-weight="900" font-size="15" fill="${W}">PRO</text></g>`,
  stark: `<g class="stk-pop"><rect x="8" y="34" width="104" height="52" rx="14" fill="${D}" transform="rotate(-6 60 60)"/>
    <text x="60" y="71" text-anchor="middle" font-family="system-ui,-apple-system,sans-serif" font-weight="900" font-size="27" letter-spacing="1" fill="${W}" transform="rotate(-6 60 60)">STARK</text></g>
    <polygon class="stk-twinkle" points="${stern(104, 22, 10, 4, 4)}" fill="#FACC15" stroke="${D}" stroke-width="3" stroke-linejoin="round"/>
    <polygon class="stk-twinkle b" points="${stern(16, 98, 8, 3, 4)}" fill="#FACC15" stroke="${D}" stroke-width="3" stroke-linejoin="round"/>`,
  daumen: `<g class="stk-bounce"><rect x="20" y="54" width="18" height="50" rx="4" fill="#22C55E" ${S}/>
    <path d="M40 58l12-30c3-8 16-7 15 3l-3 21h22c7 0 11 6 9 12l-8 32c-2 6-7 8-12 8H40z" fill="${W}" ${S}/>
    <path d="M70 70h22M68 84h20" fill="none" stroke="${D}" stroke-width="4" stroke-linecap="round"/></g>`
};

/** Sticker als Inline-SVG (animiert). */
export function stickerSVG(id, cls = '') {
  if (!ART[id]) return '';
  return `<svg class="stk ${cls}" viewBox="0 0 120 120" role="img" aria-label="Sticker: ${STICKER_NAMEN[id] || id}"><title>${STICKER_NAMEN[id] || id}</title>${ART[id]}</svg>`;
}
/** Sticker als eigenständige SVG-Datei (für <img>/Canvas im Foto-Editor). */
export function stickerDatei(id) {
  return ART[id] ? `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" width="240" height="240">${ART[id]}</svg>` : '';
}
export const stickerIds = () => STICKER.filter(id => ART[id]);
export const hatSticker = id => !!ART[id];
