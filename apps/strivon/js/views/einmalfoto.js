// Einmal-Fotos: aufnehmen (Front-/Rückkamera oder Foto-Mediathek), Vorschau mit Anzeigedauer, und einmal ansehen.
// Ansehen im Browser: Das Bild existiert nur im Speicher und wird auf ein Canvas gezeichnet – kein <img>, keine
// Bild-Adresse, kein Kontextmenü, kein Ziehen; beim Verlassen des Fensters schließt es sofort, danach werden die Bytes
// überschrieben. Einen Screenshot kann ein Browser technisch nicht verhindern – das sagt die App ehrlich.
// In der iPhone-App zeigt das native Plugin (StrivonNative.einmalFotoZeigen) das Bild außerhalb der WebView an.
import { icon, esc, toast, shrinkImage } from '../ui.js';
import { native } from '../platform.js';
import { nativeCall, onNative } from '../native.js';
import { DAUER, DAUER_STANDARD, FOTO_MAX_PX, fitSize, toBase64 } from '../core/chat.js';

const HINWEIS_SENDEN = 'Wird nach dem Ansehen gelöscht. In der iPhone-App sind Einmal-Fotos vor Screenshots geschützt und ein Screenshot wird dir gemeldet; im Browser lässt sich ein Screenshot technisch nicht verhindern.';
export const HINWEIS_BROWSER = 'Im Browser kann ein Screenshot nicht verhindert werden. In der iPhone-App sind Einmal-Fotos geschützt.';

function overlay(cls, label) {
  const root = document.createElement('div');
  root.className = `ef ${cls}`;
  root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-label', label);
  document.body.appendChild(root); document.body.classList.add('ef-open');
  const block = e => e.preventDefault();
  root.addEventListener('contextmenu', block); root.addEventListener('dragstart', block);
  return { root, remove: () => { root.remove(); if (!document.querySelector('.ef')) document.body.classList.remove('ef-open'); } };
}
const toBlob = (c, q = 0.85) => new Promise((res, rej) => c.toBlob(b => (b ? res(b) : rej(new Error('Bild konnte nicht erstellt werden.'))), 'image/jpeg', q));

// ------------------------------------------------------------------ Aufnehmen
/** Kamera bzw. Mediathek → Vorschau → { blob, dauer } oder null (abgebrochen). */
export function einmalFotoAufnehmen() {
  return new Promise(resolve => {
    const { root, remove } = overlay('ef-cam', 'Einmal-Foto aufnehmen');
    let stream = null, facing = 'user', shot = null, dauer = DAUER_STANDARD, closed = false;
    const lastFocus = document.activeElement;
    const stop = () => { try { stream?.getTracks().forEach(t => t.stop()); } catch { /* */ } stream = null; };
    const finish = r => {
      if (closed) return; closed = true; stop();
      document.removeEventListener('visibilitychange', onVis); document.removeEventListener('keydown', onKey);
      remove(); lastFocus?.focus?.(); resolve(r);
    };
    const onKey = e => { if (e.key === 'Escape') finish(null); };
    const onVis = () => { if (document.hidden) stop(); else if (!shot && !closed) start(); };
    document.addEventListener('visibilitychange', onVis); document.addEventListener('keydown', onKey);

    const camHTML = () => `<video playsinline muted autoplay class="${facing === 'user' ? 'mirror' : ''}"></video>
      <p class="ef-msg" aria-live="polite"></p>
      <div class="ef-top"><button class="ef-btn" data-c="close" aria-label="Schließen">${icon('x')}</button><span class="ef-title">Einmal-Foto</span><button class="ef-btn" data-c="flip" aria-label="Kamera wechseln" hidden>${icon('swap')}</button></div>
      <div class="ef-bottom"><label class="ef-btn" aria-label="Aus der Foto-Mediathek wählen">${icon('upload')}<input type="file" accept="image/*" data-c="pick" hidden></label>
        <button class="ef-shutter" data-c="shot" aria-label="Foto aufnehmen"><span></span></button>
        <label class="ef-btn ef-sys" aria-label="Kamera des Geräts öffnen" hidden>${icon('camera')}<input type="file" accept="image/*" capture="user" data-c="pick" hidden></label></div>`;
    const previewHTML = () => `<div class="ef-stage"></div>
      <div class="ef-top"><button class="ef-btn" data-c="close" aria-label="Verwerfen und schließen">${icon('x')}</button><span class="ef-title">Vorschau</span><span class="ef-btn ghost"></span></div>
      <div class="ef-sheet"><p class="ef-label">Anzeigedauer</p>
        <div class="ef-dauer" role="radiogroup" aria-label="Anzeigedauer">${DAUER.map(([s, l]) => `<button role="radio" data-d="${s}" aria-checked="${s === dauer}">${esc(l)}</button>`).join('')}</div>
        <p class="ef-note">${esc(HINWEIS_SENDEN)}</p>
        <div class="ef-actions"><button class="btn ghost" data-c="again">${icon('refresh')}Neu</button><button class="btn primary" data-c="send">${icon('send')}Senden</button></div></div>`;

    const showCam = () => { shot = null; root.classList.remove('preview'); root.innerHTML = camHTML(); start(); };
    const showPreview = canvas => {
      root.classList.add('preview'); root.innerHTML = previewHTML();
      canvas.className = 'ef-img'; root.querySelector('.ef-stage').appendChild(canvas);
      root.querySelector('[data-c=send]').focus();
    };
    const msg = t => { const m = root.querySelector('.ef-msg'); if (m) m.textContent = t; };
    async function start() {
      stop();
      const v = root.querySelector('video'); if (!v) return;
      if (!navigator.mediaDevices?.getUserMedia) { noLive('Live-Kamera ist hier nicht verfügbar – nutze die Kamera deines Geräts oder ein Foto aus der Mediathek.'); return; }
      try { stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: facing }, width: { ideal: 1920 }, height: { ideal: 1080 } } }); }
      catch (e) { noLive(e?.name === 'NotAllowedError' || e?.name === 'SecurityError' ? 'Kamera nicht freigegeben – du kannst ein Foto aus der Mediathek wählen oder die Kamera in den Einstellungen erlauben.' : 'Kamera konnte nicht gestartet werden – nutze die Kamera deines Geräts oder ein Foto aus der Mediathek.'); return; }
      if (closed || shot) { stop(); return; }
      v.srcObject = stream; v.className = facing === 'user' ? 'mirror' : '';
      try { await v.play(); } catch { /* muted autoplay */ }
      root.classList.add('live');
      navigator.mediaDevices.enumerateDevices?.().then(d => { const f = root.querySelector('[data-c=flip]'); if (f) f.hidden = d.filter(x => x.kind === 'videoinput').length < 2; }).catch(() => {});
    }
    function noLive(text) { root.classList.remove('live'); root.classList.add('nolive'); msg(text); const s = root.querySelector('.ef-sys'); if (s) s.hidden = false; const sh = root.querySelector('[data-c=shot]'); if (sh) sh.hidden = true; }
    async function capture() {
      const v = root.querySelector('video'); if (!stream || !v?.videoWidth) return;
      const { w, h } = fitSize(v.videoWidth, v.videoHeight, FOTO_MAX_PX);
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const ctx = c.getContext('2d');
      if (facing === 'user') { ctx.translate(w, 0); ctx.scale(-1, 1); } // so wie in der Vorschau gesehen
      ctx.drawImage(v, 0, 0, w, h);
      stop(); shot = { canvas: c, blob: await toBlob(c) }; showPreview(c);
    }
    async function pick(file) {
      if (!file) return;
      try { const r = await shrinkImage(file, FOTO_MAX_PX, 0.85); stop(); shot = { canvas: r.canvas, blob: r.blob }; showPreview(r.canvas); }
      catch { toast('Dieses Bild kann nicht gelesen werden.', { type: 'err' }); }
    }
    root.addEventListener('click', e => {
      const b = e.target.closest('[data-c],[data-d]'); if (!b || b.tagName === 'INPUT') return;
      if (b.dataset.d != null) { dauer = Number(b.dataset.d); root.querySelectorAll('[data-d]').forEach(x => x.setAttribute('aria-checked', x === b)); return; }
      ({ close: () => finish(null), flip: () => { facing = facing === 'user' ? 'environment' : 'user'; start(); }, shot: capture, again: showCam, send: () => finish({ blob: shot.blob, dauer }) })[b.dataset.c]?.();
    });
    root.addEventListener('change', e => { if (e.target.dataset.c === 'pick') { const f = e.target.files?.[0]; e.target.value = ''; pick(f); } });
    showCam();
  });
}

// ------------------------------------------------------------------ Ansehen
/**
 * Einmal-Foto genau einmal zeigen. bytes werden danach vom Aufrufer überschrieben.
 * opts: { bytes:Uint8Array, type, dauer, name, onScreenshot } → Promise<{ gemeldet:boolean }>
 */
export async function einmalFotoZeigen({ bytes, type, dauer, name, onScreenshot }) {
  if (native()) {
    const offShot = await onNative('StrivonNative', 'screenshot', () => onScreenshot?.());
    try {
      const r = await nativeCall('StrivonNative', 'einmalFotoZeigen', { bild: toBase64(bytes), dauer: Number(dauer) || 0, name: String(name || '') });
      if (r?.geschuetzt === false) toast('Screenshot-Schutz ist auf diesem Gerät nicht verfügbar – ein Screenshot wird dem Absender gemeldet.', { ms: 6000 });
      return { gemeldet: !!r?.gemeldet };
    } catch (e) {
      if (e?.code !== 'unavailable') throw e; // ältere App-Version ohne Plugin-Methode: unten im Canvas zeigen
    } finally { offShot(); }
  }
  return webViewer({ bytes, type, dauer, name });
}

async function webViewer({ bytes, type, dauer, name }) {
  const bmp = await createImageBitmap(new Blob([bytes], { type: type || 'image/jpeg' }));
  return new Promise(resolve => {
    const { root, remove } = overlay('ef-view', `Einmal-Foto von ${name || 'Freund'}`);
    const secs = Number(dauer) || 0;
    root.innerHTML = `<canvas class="ef-canvas" aria-hidden="true"></canvas>
      <div class="ef-top"><span class="ef-title">${esc(name || '')}</span>
        ${secs ? `<svg class="ef-ring" viewBox="0 0 36 36" aria-label="Noch ${secs} Sekunden"><circle cx="18" cy="18" r="15.5"/><circle class="ef-ring-v" cx="18" cy="18" r="15.5" pathLength="100"/><text x="18" y="22.5">${secs}</text></svg>` : ''}
        <button class="ef-btn" data-c="report" aria-label="Foto melden">${icon('flag')}</button></div>
      <p class="ef-foot">Tippen zum Schließen · ${esc(HINWEIS_BROWSER)}</p>`;
    const cv = root.querySelector('canvas'), ctx = cv.getContext('2d');
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const W = innerWidth, H = innerHeight;
    const s = Math.min(W / bmp.width, H / bmp.height);
    cv.width = Math.round(bmp.width * s * dpr); cv.height = Math.round(bmp.height * s * dpr);
    cv.style.width = `${Math.round(bmp.width * s)}px`; cv.style.height = `${Math.round(bmp.height * s)}px`;
    ctx.drawImage(bmp, 0, 0, cv.width, cv.height);
    bmp.close?.();
    let closed = false, raf = 0, timer = 0, gemeldet = false;
    const close = () => {
      if (closed) return; closed = true;
      cancelAnimationFrame(raf); clearTimeout(timer);
      ctx.clearRect(0, 0, cv.width, cv.height); cv.width = cv.height = 0;
      document.removeEventListener('visibilitychange', onHide); removeEventListener('blur', close); removeEventListener('pagehide', close); document.removeEventListener('keydown', onKey);
      remove(); resolve({ gemeldet });
    };
    const onHide = () => { if (document.hidden) close(); };
    const onKey = e => { if (e.key === 'Escape') close(); };
    document.addEventListener('visibilitychange', onHide); addEventListener('blur', close); addEventListener('pagehide', close); document.addEventListener('keydown', onKey);
    root.addEventListener('click', e => { if (e.target.closest('[data-c=report]')) gemeldet = true; close(); });
    if (secs) {
      const t0 = performance.now(), ring = root.querySelector('.ef-ring-v'), num = root.querySelector('.ef-ring text');
      const step = now => {
        const left = Math.max(0, secs * 1000 - (now - t0));
        ring.style.strokeDashoffset = String(100 - left / (secs * 10));
        num.textContent = String(Math.ceil(left / 1000));
        if (left > 0 && !closed) raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
      timer = setTimeout(close, secs * 1000);
    }
    root.querySelector('[data-c=report]').focus();
  });
}
