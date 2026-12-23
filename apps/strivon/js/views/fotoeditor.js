// Foto vor dem Senden bearbeiten: Text (verschiebbar), Stift in wenigen Farben, Sticker/Emojis aufs Bild, Rückgängig.
// Alles wird direkt in das Canvas in voller Größe (höchstens FOTO_MAX_PX) gezeichnet – gesendet wird nur das fertige Bild.
import { icon, esc } from '../ui.js';
import { stickerDatei, stickerIds, stickerSVG } from './sticker.js';
import { STICKER_NAMEN, EMOJI_START } from '../core/chatmedien.js';

export const FARBEN = ['#FFFFFF', '#0A0A0B', '#EF4444', '#FACC15', '#22C55E', '#38BDF8', '#A855F7'];
const SCHRIFT = '800 {px}px system-ui, -apple-system, "Segoe UI", sans-serif';
const EMOJI_FONT = '{px}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
const bilder = new Map();
function stickerBild(id) {
  if (!bilder.has(id)) {
    const img = new Image();
    img.decoding = 'async';
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(stickerDatei(id))}`;
    bilder.set(id, img);
  }
  return bilder.get(id);
}

/**
 * Editor im Element `host` (Bühne) über dem Canvas `base` (wird beim Zeichnen ersetzt).
 * → { canvas, ops, undo, destroy, toolsHTML, onChange }
 */
export function fotoEditor(host, base, { onChange = () => {} } = {}) {
  const W = base.width, H = base.height;
  const orig = document.createElement('canvas'); orig.width = W; orig.height = H; orig.getContext('2d').drawImage(base, 0, 0);
  const cv = base, ctx = cv.getContext('2d');
  ctx.setTransform(1, 0, 0, 1, 0, 0); // eine Spiegelung der Frontkamera steckt schon im Bild, nicht mehr im Zeichenkontext
  cv.classList.add('ef-edit');
  let ops = [], mode = 'move', farbe = FARBEN[0], drag = null, live = null;

  function textBox(o) {
    const px = o.size * W; ctx.font = SCHRIFT.replace('{px}', px);
    const lines = o.s.split('\n'); const w = Math.max(...lines.map(l => ctx.measureText(l).width));
    return { w: w + px * 0.5, h: lines.length * px * 1.2 + px * 0.3 };
  }
  function draw() {
    ctx.clearRect(0, 0, W, H); ctx.drawImage(orig, 0, 0);
    for (const o of ops) {
      if (o.t === 'pen') {
        ctx.strokeStyle = o.c; ctx.lineWidth = o.w * W; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        ctx.beginPath(); o.pts.forEach(([x, y], i) => (i ? ctx.lineTo(x * W, y * H) : ctx.moveTo(x * W, y * H)));
        if (o.pts.length === 1) ctx.lineTo(o.pts[0][0] * W + 0.1, o.pts[0][1] * H);
        ctx.stroke();
      } else if (o.t === 'text') {
        const px = o.size * W; ctx.font = SCHRIFT.replace('{px}', px); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        const lines = o.s.split('\n'), y0 = o.y * H - (lines.length - 1) * px * 0.6;
        ctx.lineJoin = 'round'; ctx.lineWidth = px * 0.16; ctx.strokeStyle = o.c === '#0A0A0B' ? 'rgba(255,255,255,.85)' : 'rgba(0,0,0,.6)'; ctx.fillStyle = o.c;
        lines.forEach((l, i) => { ctx.strokeText(l, o.x * W, y0 + i * px * 1.2); ctx.fillText(l, o.x * W, y0 + i * px * 1.2); });
      } else if (o.t === 'emo') {
        const px = o.size * W; ctx.font = EMOJI_FONT.replace('{px}', px); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(o.s, o.x * W, o.y * H);
      } else if (o.t === 'stk') {
        const img = stickerBild(o.id), s = o.size * W;
        if (img.complete && img.naturalWidth) ctx.drawImage(img, o.x * W - s / 2, o.y * H - s / 2, s, s);
        else img.addEventListener('load', draw, { once: true });
      }
    }
    onChange(ops.length);
  }
  const pos = e => { const r = cv.getBoundingClientRect(); return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))]; };
  function hit([x, y]) {
    for (let i = ops.length - 1; i >= 0; i--) {
      const o = ops[i]; if (o.t === 'pen') continue;
      const b = o.t === 'text' ? textBox(o) : { w: o.size * W, h: o.size * W };
      if (Math.abs(x * W - o.x * W) <= b.w / 2 && Math.abs(y * H - o.y * H) <= b.h / 2) return o;
    }
    return null;
  }
  const down = e => {
    if (e.button > 0) return;
    const p = pos(e);
    if (mode === 'pen') { live = { t: 'pen', c: farbe, w: 0.012, pts: [p] }; ops.push(live); draw(); }
    else { const o = hit(p); if (o) drag = { o, dx: o.x - p[0], dy: o.y - p[1] }; }
    if (live || drag) { cv.setPointerCapture?.(e.pointerId); e.preventDefault(); }
  };
  const move = e => {
    if (!live && !drag) return;
    const p = pos(e);
    if (live) { const last = live.pts[live.pts.length - 1]; if (Math.hypot(p[0] - last[0], p[1] - last[1]) > 0.002) { live.pts.push(p); draw(); } }
    else { drag.o.x = Math.min(1, Math.max(0, p[0] + drag.dx)); drag.o.y = Math.min(1, Math.max(0, p[1] + drag.dy)); draw(); }
  };
  const up = () => { live = null; drag = null; };
  cv.addEventListener('pointerdown', down); cv.addEventListener('pointermove', move); cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);

  const api = {
    canvas: cv,
    get ops() { return ops; },
    get mode() { return mode; },
    setMode(m) { mode = m; host.classList.toggle('ef-pen', m === 'pen'); },
    setFarbe(c) { farbe = c; },
    get farbe() { return farbe; },
    text(s) { s = String(s || '').trim().slice(0, 120); if (!s) return; ops.push({ t: 'text', s, c: farbe, x: 0.5, y: 0.42, size: 0.075 }); draw(); },
    sticker(id) { ops.push({ t: 'stk', id, x: 0.5, y: 0.5, size: 0.34 }); draw(); },
    emoji(s) { ops.push({ t: 'emo', s, x: 0.5, y: 0.5, size: 0.2 }); draw(); },
    undo() { ops.pop(); draw(); },
    destroy() { cv.removeEventListener('pointerdown', down); cv.removeEventListener('pointermove', move); cv.removeEventListener('pointerup', up); cv.removeEventListener('pointercancel', up); }
  };
  draw();
  return api;
}

export const editorToolsHTML = () => `<div class="ef-tools" role="toolbar" aria-label="Foto bearbeiten">
  <button class="ef-btn" data-e="text" aria-label="Text hinzufügen"><span class="ef-t">Aa</span></button>
  <button class="ef-btn" data-e="pen" aria-label="Zeichnen" aria-pressed="false">${icon('edit')}</button>
  <button class="ef-btn" data-e="stk" aria-label="Sticker oder Emoji hinzufügen"><span class="ef-t">☺</span></button>
  <button class="ef-btn" data-e="undo" aria-label="Rückgängig" disabled>${icon('refresh')}</button></div>`;
export const paletteHTML = aktiv => `<div class="ef-palette" role="radiogroup" aria-label="Farbe" hidden>${FARBEN.map(c => `<button role="radio" data-f="${c}" aria-checked="${c === aktiv}" aria-label="Farbe ${c}" style="--f:${c}"></button>`).join('')}</div>`;
export const trayHTML = () => `<div class="ef-tray" hidden><div class="ef-tray-g">${stickerIds().map(id => `<button data-stk="${id}" aria-label="${esc(STICKER_NAMEN[id])}">${stickerSVG(id)}</button>`).join('')}</div>
  <div class="ef-tray-e">${EMOJI_START.map(e => `<button data-emo="${e}" aria-label="${e}">${e}</button>`).join('')}</div></div>`;
export const textInHTML = () => `<form class="ef-textin" hidden><input maxlength="120" placeholder="Text" aria-label="Text aufs Foto" enterkeyhint="done" autocomplete="off"><button class="btn primary small">Fertig</button></form>`;
