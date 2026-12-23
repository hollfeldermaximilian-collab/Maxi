// Einmal-Fotos: aufnehmen (Front-/Rückkamera oder Foto-Mediathek), Vorschau mit Anzeigedauer, und einmal ansehen.
// Ansehen im Browser: Das Bild existiert nur im Speicher und wird auf ein Canvas gezeichnet – kein <img>, keine
// Bild-Adresse, kein Kontextmenü, kein Ziehen; beim Verlassen des Fensters schließt es sofort, danach werden die Bytes
// überschrieben. Einen Screenshot kann ein Browser technisch nicht verhindern – das sagt die App ehrlich.
// In der iPhone-App zeigt das native Plugin (StrivonNative.einmalFotoZeigen) das Bild außerhalb der WebView an.
// Aufnehmen: Selbstauslöser (Aus/3/5/10 s, gemerkt), Blitz (Taschenlampe der Rückkamera bzw. heller Bildschirm vorne),
// danach Bearbeiten (Text, Stift, Sticker, Rückgängig) und Senden als Einmal-Foto oder „im Chat behalten“.
import { icon, esc, toast, shrinkImage } from '../ui.js';
import { fotoEditor, editorToolsHTML, paletteHTML, trayHTML, textInHTML, FARBEN } from './fotoeditor.js';
import { naechsterTimer, BILDTEXT_MAX } from '../core/chatmedien.js';
import { native } from '../platform.js';
import { nativeCall, onNative } from '../native.js';
import { DAUER, DAUER_STANDARD, FOTO_MAX_PX, fitSize, toBase64 } from '../core/chat.js';

const HINWEIS_SENDEN = 'Wird nach dem Ansehen gelöscht. In der iPhone-App sind Einmal-Fotos vor Screenshots geschützt und ein Screenshot wird dir gemeldet; im Browser lässt sich ein Screenshot technisch nicht verhindern.';
export const HINWEIS_BROWSER = 'Im Browser kann ein Screenshot nicht verhindert werden. In der iPhone-App sind Einmal-Fotos geschützt.';
const HINWEIS_BEHALTEN = 'Bleibt im Chat, bis du es löschst. Alle im Chat können es beliebig oft ansehen und speichern.';
const merk = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, String(v)); } catch { /* privat */ } return null; };
const warte = ms => new Promise(r => setTimeout(r, ms));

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
/** Kamera bzw. Mediathek → Bearbeiten → { blob, dauer, modus: 'einmal'|'behalten', text, w, h } oder null (abgebrochen).
 *  weiter: Knopf heißt „Weiter“ (danach Empfänger wählen). */
export function einmalFotoAufnehmen({ weiter = false } = {}) {
  return new Promise(resolve => {
    const { root, remove } = overlay('ef-cam', 'Foto aufnehmen');
    let stream = null, facing = 'user', shot = null, dauer = DAUER_STANDARD, closed = false;
    let timer = Number(merk('strivon.kamera.timer')) || 0, blitz = merk('strivon.kamera.blitz') === '1', torch = false, count = 0, modus = 'einmal', editor = null;
    const lastFocus = document.activeElement;
    const stop = () => { try { stream?.getTracks().forEach(t => t.stop()); } catch { /* */ } stream = null; };
    const finish = r => {
      if (closed) return; closed = true; abbrechen(true); editor?.destroy(); stop();
      document.removeEventListener('visibilitychange', onVis); document.removeEventListener('keydown', onKey);
      remove(); lastFocus?.focus?.(); resolve(r);
    };
    const onKey = e => { if (e.key === 'Escape') finish(null); };
    const onVis = () => { if (document.hidden) { abbrechen(true); stop(); } else if (!shot && !closed) start(); };
    document.addEventListener('visibilitychange', onVis); document.addEventListener('keydown', onKey);

    const camHTML = () => `<video playsinline muted autoplay class="${facing === 'user' ? 'mirror' : ''}"></video>
      <p class="ef-msg" aria-live="polite"></p>
      <div class="ef-top"><button class="ef-btn" data-c="close" aria-label="Schließen">${icon('x')}</button><span class="ef-title">Foto</span>
        <span class="ef-right"><button class="ef-btn${blitz ? ' on' : ''}" data-c="blitz" aria-pressed="${blitz}" aria-label="Blitz" hidden>${icon('bolt')}</button>
        <button class="ef-btn ef-timer${timer ? ' on' : ''}" data-c="timer" aria-label="Selbstauslöser: ${timer ? `${timer} Sekunden` : 'aus'}">${icon('timer')}<b>${timer ? `${timer}s` : ''}</b></button>
        <button class="ef-btn" data-c="flip" aria-label="Kamera wechseln" hidden>${icon('swap')}</button></span></div>
      <div class="ef-count" hidden><b aria-live="assertive"></b><span>Tippen zum Abbrechen</span></div><div class="ef-flash" hidden></div>
      <div class="ef-bottom"><label class="ef-btn" aria-label="Aus der Foto-Mediathek wählen">${icon('upload')}<input type="file" accept="image/*" data-c="pick" hidden></label>
        <button class="ef-shutter" data-c="shot" aria-label="Foto aufnehmen"><span></span></button>
        <label class="ef-btn ef-sys" aria-label="Kamera des Geräts öffnen" hidden>${icon('camera')}<input type="file" accept="image/*" capture="user" data-c="pick" hidden></label></div>`;
    const previewHTML = () => `<div class="ef-stage"></div>
      <div class="ef-top"><button class="ef-btn" data-c="close" aria-label="Verwerfen und schließen">${icon('x')}</button>${editorToolsHTML()}</div>
      ${paletteHTML(FARBEN[0])}${trayHTML()}${textInHTML()}
      <div class="ef-sheet"><div class="ef-modus" role="radiogroup" aria-label="Wie senden?">
          <button role="radio" data-m="einmal" aria-checked="${modus === 'einmal'}">Einmal ansehen</button><button role="radio" data-m="behalten" aria-checked="${modus === 'behalten'}">Im Chat behalten</button></div>
        <div data-modus="einmal"${modus === 'einmal' ? '' : ' hidden'}><p class="ef-label">Anzeigedauer</p>
          <div class="ef-dauer" role="radiogroup" aria-label="Anzeigedauer">${DAUER.map(([s, l]) => `<button role="radio" data-d="${s}" aria-checked="${s === dauer}">${esc(l)}</button>`).join('')}</div>
          <p class="ef-note">${esc(HINWEIS_SENDEN)}</p></div>
        <div data-modus="behalten"${modus === 'behalten' ? '' : ' hidden'}><input class="ef-cap" maxlength="${BILDTEXT_MAX}" placeholder="Bildunterschrift (optional)" aria-label="Bildunterschrift" enterkeyhint="done">
          <p class="ef-note">${esc(HINWEIS_BEHALTEN)}</p></div>
        <div class="ef-actions"><button class="btn ghost" data-c="again">${icon('refresh')}Neu</button><button class="btn primary" data-c="send">${icon(weiter ? 'right' : 'send')}${weiter ? 'Weiter' : 'Senden'}</button></div></div>`;

    const showCam = () => { shot = null; editor?.destroy(); editor = null; root.classList.remove('preview'); root.innerHTML = camHTML(); start(); };
    const showPreview = canvas => {
      root.classList.add('preview'); root.innerHTML = previewHTML();
      canvas.className = 'ef-img'; const stage = root.querySelector('.ef-stage'); stage.appendChild(canvas);
      editor = fotoEditor(stage, canvas, { onChange: n => { const u = root.querySelector('[data-e=undo]'); if (u) u.disabled = !n; } });
      root.querySelector('[data-c=send]').focus();
    };
    const zeige = (sel, an) => { const x = root.querySelector(sel); if (x) x.hidden = !an; return x; };
    function werkzeug(e) {
      if (!editor) return;
      if (e === 'undo') { editor.undo(); return; }
      const pen = e === 'pen' && editor.mode !== 'pen';
      editor.setMode(pen ? 'pen' : 'move');
      root.querySelector('[data-e=pen]')?.setAttribute('aria-pressed', pen);
      root.querySelector('[data-e=pen]')?.classList.toggle('on', pen);
      const tray = e === 'stk' && root.querySelector('.ef-tray')?.hidden, txt = e === 'text';
      zeige('.ef-tray', tray); zeige('.ef-palette', pen || txt);
      const f = zeige('.ef-textin', txt); if (txt) { f.querySelector('input').value = ''; f.querySelector('input').focus(); }
    }
    function blitzen() { // → Funktion, die den Blitz wieder ausschaltet
      if (!blitz) return Promise.resolve(() => {});
      const track = stream?.getVideoTracks?.()[0];
      if (facing === 'environment' && torch && track) {
        return track.applyConstraints({ advanced: [{ torch: true }] }).then(() => warte(350)).then(() => () => track.applyConstraints({ advanced: [{ torch: false }] }).catch(() => {})).catch(() => () => {});
      }
      if (facing !== 'user') return Promise.resolve(() => {});
      const f = root.querySelector('.ef-flash'); if (!f) return Promise.resolve(() => {});
      f.hidden = false; return warte(280).then(() => () => { f.hidden = true; });
    }
    function abbrechen(still = false) {
      if (!count) return; clearInterval(count); count = 0; root.classList.remove('counting');
      zeige('.ef-count', false); if (!still) msg('');
    }
    function ausloesen() {
      if (!stream || count) return;
      if (!timer) { capture(); return; }
      let left = timer; const c = zeige('.ef-count', true), n = c.querySelector('b');
      msg(''); root.classList.add('counting'); n.textContent = String(left);
      count = setInterval(() => {
        left -= 1;
        if (left <= 0) { abbrechen(true); capture(); return; }
        n.textContent = String(left); n.classList.remove('tick'); void n.offsetWidth; n.classList.add('tick');
      }, 1000);
    }
    function werkzeugeKamera() {
      const b = root.querySelector('[data-c=blitz]'); if (!b) return;
      const track = stream?.getVideoTracks?.()[0];
      try { torch = !!track?.getCapabilities?.().torch; } catch { torch = false; }
      b.hidden = !(facing === 'user' || torch); // Rückkamera ohne Taschenlampe: kein Blitz-Knopf
    }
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
      root.classList.add('live'); werkzeugeKamera();
      navigator.mediaDevices.enumerateDevices?.().then(d => { const f = root.querySelector('[data-c=flip]'); if (f) f.hidden = d.filter(x => x.kind === 'videoinput').length < 2; }).catch(() => {});
    }
    function noLive(text) { root.classList.remove('live'); root.classList.add('nolive'); msg(text); const s = root.querySelector('.ef-sys'); if (s) s.hidden = false; const sh = root.querySelector('[data-c=shot]'); if (sh) sh.hidden = true; }
    async function capture() {
      const v = root.querySelector('video'); if (!stream || !v?.videoWidth) return;
      const { w, h } = fitSize(v.videoWidth, v.videoHeight, FOTO_MAX_PX);
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const ctx = c.getContext('2d');
      const aus = await blitzen();
      if (closed || !stream) { aus(); return; }
      if (facing === 'user') { ctx.translate(w, 0); ctx.scale(-1, 1); } // so wie in der Vorschau gesehen
      ctx.drawImage(v, 0, 0, w, h); ctx.setTransform(1, 0, 0, 1, 0, 0);
      aus(); stop(); shot = { canvas: c, blob: await toBlob(c) }; showPreview(c);
    }
    async function pick(file) {
      if (!file) return;
      try { const r = await shrinkImage(file, FOTO_MAX_PX, 0.85); stop(); shot = { canvas: r.canvas, blob: r.blob }; showPreview(r.canvas); }
      catch { toast('Dieses Bild kann nicht gelesen werden.', { type: 'err' }); }
    }
    async function senden(b) {
      b.disabled = true;
      let blob = shot.blob;
      if (editor?.ops.length) { try { blob = await toBlob(editor.canvas); } catch { b.disabled = false; toast('Bild konnte nicht erstellt werden.', { type: 'err' }); return; } }
      const text = modus === 'behalten' ? (root.querySelector('.ef-cap')?.value || '').trim().slice(0, BILDTEXT_MAX) : '';
      finish({ blob, dauer, modus, text, w: shot.canvas.width, h: shot.canvas.height });
    }
    root.addEventListener('click', e => {
      if (count) { e.preventDefault(); abbrechen(); return; } // Selbstauslöser läuft: Tippen bricht ab
      const b = e.target.closest('[data-c],[data-d],[data-e],[data-f],[data-m],[data-stk],[data-emo]'); if (!b || b.tagName === 'INPUT') return;
      if (b.dataset.d != null) { dauer = Number(b.dataset.d); root.querySelectorAll('[data-d]').forEach(x => x.setAttribute('aria-checked', x === b)); return; }
      if (b.dataset.m) { modus = b.dataset.m; root.querySelectorAll('[data-m]').forEach(x => x.setAttribute('aria-checked', x === b)); root.querySelectorAll('[data-modus]').forEach(x => { x.hidden = x.dataset.modus !== modus; }); return; }
      if (b.dataset.e) { werkzeug(b.dataset.e); return; }
      if (b.dataset.f) { editor?.setFarbe(b.dataset.f); root.querySelectorAll('[data-f]').forEach(x => x.setAttribute('aria-checked', x === b)); return; }
      if (b.dataset.stk) { editor?.sticker(b.dataset.stk); zeige('.ef-tray', false); return; }
      if (b.dataset.emo) { editor?.emoji(b.dataset.emo); zeige('.ef-tray', false); return; }
      ({ close: () => finish(null), flip: () => { facing = facing === 'user' ? 'environment' : 'user'; start(); }, shot: ausloesen, again: showCam, send: () => senden(b),
        timer: () => { timer = naechsterTimer(timer); merk('strivon.kamera.timer', timer); b.classList.toggle('on', !!timer); b.querySelector('b').textContent = timer ? `${timer}s` : ''; b.setAttribute('aria-label', `Selbstauslöser: ${timer ? `${timer} Sekunden` : 'aus'}`); msg(timer ? `Selbstauslöser: ${timer} Sekunden` : 'Selbstauslöser aus'); setTimeout(() => { if (!count) msg(''); }, 1400); },
        blitz: () => { blitz = !blitz; merk('strivon.kamera.blitz', blitz ? 1 : 0); b.classList.toggle('on', blitz); b.setAttribute('aria-pressed', blitz); msg(blitz ? 'Blitz an' : 'Blitz aus'); setTimeout(() => { if (!count) msg(''); }, 1200); } })[b.dataset.c]?.();
    });
    root.addEventListener('submit', e => {
      if (!e.target.matches('.ef-textin')) return;
      e.preventDefault(); editor?.text(e.target.querySelector('input').value); e.target.hidden = true; zeige('.ef-palette', false);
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
