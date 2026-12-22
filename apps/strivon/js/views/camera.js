// Eigene Kamera für „Mahlzeit erfassen“: Live-Bild mit Rahmen zum Ausrichten, drei Modi (Essen, Barcode, Nährwerte),
// Barcode wird live erkannt (ohne Auslöser), Blitz/Zoom nur, wenn das Gerät es kann. Essen und Nährwerttabellen
// erkennt die iOS-App auf dem Gerät (Apple Vision); auf der Webseite nur, wenn die Server-KI eingerichtet ist (opts.ai). Bilder bleiben auf dem Gerät,
// bis du sie bewusst auswertest. Ohne Kamerafreigabe: Auslöser öffnet die System-Kamera, Galerie geht immer.
import { icon, esc } from '../ui.js';
import { loadVendor } from '../platform.js';
import { canonicalGTIN, confirmer } from '../core/barcode.js';

const BD_FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'itf'];
/** ZXing-Leser für Lebensmittel-Strichcodes; hard = gründlicher (mehr Bildzeilen).
 *  Ohne UPC-E: der UPC-E-Leser von @zxing/library 0.21.3 liefert nie ein Ergebnis (Fehler in der Bibliothek).
 *  UPC-E lesen der native iOS-Scanner und BarcodeDetector; eingetippt wird UPC-E in core/barcode.js umgerechnet. */
function zxReader(Z, hard) {
  const h = new Map();
  h.set(Z.DecodeHintType.POSSIBLE_FORMATS, [Z.BarcodeFormat.EAN_13, Z.BarcodeFormat.EAN_8, Z.BarcodeFormat.UPC_A, Z.BarcodeFormat.ITF]);
  if (hard) h.set(Z.DecodeHintType.TRY_HARDER, true);
  const r = new Z.MultiFormatReader(); r.setHints(h); return r;
}
/** Einen Canvas mit ZXing lesen: binarizer 'hybrid' | 'global', invert = helle Striche auf dunklem Grund. → {text, format} | null */
function zxDecode(Z, reader, canvas, { binarizer = 'hybrid', invert = false } = {}) {
  try {
    let src = new Z.HTMLCanvasElementLuminanceSource(canvas);
    if (invert) src = new Z.InvertedLuminanceSource(src);
    const bin = binarizer === 'global' ? new Z.GlobalHistogramBinarizer(src) : new Z.HybridBinarizer(src);
    const r = reader.decode(new Z.BinaryBitmap(bin));
    return { text: r.getText(), format: String(Z.BarcodeFormat[r.getBarcodeFormat()] || '') };
  } catch { return null; } finally { reader.reset?.(); }
}
async function bdDetector() {
  if (!('BarcodeDetector' in window)) return null;
  try {
    const f = await window.BarcodeDetector.getSupportedFormats?.();
    const formats = f ? BD_FORMATS.filter(x => f.includes(x)) : BD_FORMATS;
    return formats.includes('ean_13') ? new window.BarcodeDetector({ formats }) : null;
  } catch { return null; }
}

/**
 * Strichcode auf einem Foto (Datei/Blob) suchen → GTIN oder null. Versucht mehrere Größen, Ausschnitte (Mitte),
 * zwei Binarisierer, um 90° gedreht und invertiert. Läuft nur auf dem Gerät.
 */
export async function decodeBarcodeFile(file) {
  const bmp = await createImageBitmap(file);
  const det = await bdDetector();
  if (det) {
    try { for (const r of await det.detect(bmp)) { const c = canonicalGTIN(r.rawValue, r.format); if (c) return c; } } catch { /* weiter mit ZXing */ }
  }
  const Z = await loadVendor('zxing');
  const hard = zxReader(Z, true);
  // Ausschnitt (cut = Rand je Seite) auf höchstens maxW Pixel Breite der Striche; rot: um 90° gedreht (Code hochkant fotografiert)
  const draw = (maxW, cut = 0, rot = false) => {
    const sx = bmp.width * cut, sy = bmp.height * cut, sw = bmp.width * (1 - 2 * cut), sh = bmp.height * (1 - 2 * cut);
    const sc = Math.min(1, maxW / (rot ? sh : sw));
    const w = Math.round(sw * sc), h = Math.round(sh * sc);
    const c = document.createElement('canvas'); c.width = rot ? h : w; c.height = rot ? w : h;
    const x = c.getContext('2d');
    if (rot) { x.translate(h, 0); x.rotate(Math.PI / 2); }
    x.drawImage(bmp, sx, sy, sw, sh, 0, 0, w, h);
    return c;
  };
  // [Breite, Rand, Binarisierer, invertiert, gedreht]
  const tries = [[1200, 0, 'hybrid'], [1200, 0.2, 'hybrid'], [800, 0, 'global'], [1200, 0, 'hybrid', false, true], [1800, 0, 'hybrid'],
    [1400, 0.25, 'global'], [1000, 0.1, 'hybrid', true], [1400, 0.2, 'global', false, true]];
  for (const [w, cut, binarizer, invert, rot] of tries) {
    const r = zxDecode(Z, hard, draw(w, cut, rot), { binarizer, invert });
    const c = r && canonicalGTIN(r.text, r.format);
    if (c) return c;
  }
  return null;
}

const S = (d, extra = '') => `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${extra}>${d}</svg>`;
const SVG = {
  meal: S('<path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2"/><path d="M7.5 12.5h9a4.5 4.5 0 0 1-9 0z"/><path d="M10.5 10.2c.3-.9 1-1.4 1.8-1.4M13.8 8.6l.7-1.1"/>'),
  barcode: S('<path d="M4 6v12M7 6v12M10 6v12M13.5 6v12M16 6v12M20 6v12"/><path d="M8.5 6v12M17.8 6v12" stroke-width="1"/>'),
  label: S('<rect x="5" y="3.5" width="14" height="17" rx="2.5"/><path d="M8 7.5h8M8 11h8M8 14h5M8 17h6"/>'),
  image: S('<rect x="3.5" y="5" width="17" height="14" rx="2.5"/><circle cx="9" cy="10" r="1.6"/><path d="m5 17 4.5-4.5 3 3 2.5-2.5L19 17"/>'),
  flash: S('<path d="M13 3 6 13.5h5L10.5 21 18 10h-5z"/>'),
  flashOff: S('<path d="M13 3 9.7 8M8 11l-2 2.5h5L10.5 21l3.6-5.3M15.4 13.4 18 10h-4.2M3.5 3.5l17 17"/>'),
  keys: S('<rect x="3" y="6" width="18" height="12" rx="2.5"/><path d="M7 10h.01M10.5 10h.01M14 10h.01M17 10h.01M8 14h8"/>')
};

export const CAM_MODES = {
  meal: { label: 'Essen', ai: true, title: 'Essen fotografieren', text: 'Das ganze Gericht von oben in den Rahmen, gut beleuchtet. STRIVON schlägt passende Lebensmittel vor – du wählst aus und prüfst die Menge, bevor etwas gespeichert wird.', hint: 'Gericht in den Rahmen, dann auslösen' },
  barcode: { label: 'Barcode', ai: false, title: 'Barcode scannen', text: 'Halte den Strichcode der Packung in den Rahmen. STRIVON erkennt ihn automatisch – ganz ohne Foto, direkt auf deinem Gerät.', hint: 'Strichcode in den Rahmen halten' },
  label: { label: 'Nährwerte', ai: true, title: 'Nährwerttabelle', text: 'Halte die Nährwerttabelle der Packung in den Rahmen und löse aus. STRIVON liest die Werte pro 100 g ab – du vergleichst jede Zahl mit dem Etikett.', hint: 'Tabelle in den Rahmen, dann auslösen' }
};

function introArt(mode) {
  if (mode === 'barcode') return `<div class="ci-art ci-bc">${SVG.barcode.replace('width="24" height="24"', 'width="150" height="80"').replace('stroke-width="1.9"', 'stroke-width="1.5"')}<span>4 006381 333931</span></div>`;
  if (mode === 'label') return `<div class="ci-art ci-lab"><b>Nährwerte</b><span class="r h"><i></i><i>pro 100 g</i></span>${[['Energie', '1 520 kJ / 362 kcal'], ['Fett', '6,5 g'], ['Kohlenhydrate', '59 g'], ['davon Zucker', '1,2 g'], ['Eiweiß', '13 g'], ['Salz', '0,02 g']].map(([a, b]) => `<span class="r"><i>${a}</i><i>${b}</i></span>`).join('')}</div>`;
  return `<div class="ci-art ci-meal">${SVG.meal.replace('width="24" height="24"', 'width="96" height="96"').replace('stroke-width="1.9"', 'stroke-width="1.2"')}</div>`;
}

const seenKey = 'strivon.camIntro';
const seen = () => { try { return JSON.parse(localStorage.getItem(seenKey) || '[]'); } catch { return []; } };
const markSeen = m => { try { localStorage.setItem(seenKey, JSON.stringify([...new Set([...seen(), m])])); } catch { /* privat */ } };

/**
 * Öffnet die Kamera als Vollbild.
 * opts: { mode, ai:boolean, onShot(blob, mode), onCode(code), onGallery(file, mode), onManual(), onBarcodeMode() }
 * onBarcodeMode: in der iOS-App öffnet der Barcode-Modus stattdessen den nativen Scanner.
 */
export function openCamera({ mode = 'meal', ai = true, onShot, onCode, onGallery, onManual, onBarcodeMode }) {
  const root = document.createElement('div');
  root.className = 'cam';
  root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-label', 'Kamera');
  root.innerHTML = `<video playsinline muted autoplay></video>
    <div class="cam-frame"><i class="tl"></i><i class="tr"></i><i class="bl"></i><i class="br"></i><span class="cam-line"></span></div>
    <div class="cam-top"><button class="cam-btn" data-c="close" aria-label="Kamera schließen">${icon('x')}</button><button class="cam-btn" data-c="help" aria-label="Hilfe zu diesem Modus"><b>?</b></button></div>
    <div class="cam-intro" hidden></div>
    <div class="cam-bottom">
      <p class="cam-msg" aria-live="polite"></p>
      <div class="cam-found" hidden></div>
      <div class="cam-zoom" hidden></div>
      <div class="cam-modes" role="group" aria-label="Modus">${Object.entries(CAM_MODES).map(([k, m]) => `<button data-m="${k}" aria-pressed="${k === mode}">${SVG[k]}<span>${m.label}</span></button>`).join('')}</div>
      <div class="cam-ctrl">
        <button class="cam-btn" data-c="torch" aria-label="Licht an" hidden>${SVG.flashOff}</button>
        <button class="cam-shutter" data-c="shot" aria-label="Foto aufnehmen"><span></span></button>
        <button class="cam-type" data-c="manual" hidden>${SVG.keys}<span>Nummer eintippen</span></button>
        <label class="cam-btn" aria-label="Bild aus der Galerie">${SVG.image}<input type="file" accept="image/*" data-c="gallery" hidden></label>
      </div>
    </div>
    <input type="file" accept="image/*" capture="environment" data-c="file" hidden>`;
  document.body.appendChild(root);
  document.body.classList.add('cam-open');
  const $ = q => root.querySelector(q);
  const video = $('video'), frame = $('.cam-frame'), msg = $('.cam-msg'), found = $('.cam-found'), intro = $('.cam-intro');
  let stream = null, track = null, caps = {}, closed = false, torch = false, scanTimer = null, busy = false, lastFound = null, noLive = false;
  let detector = null, Z = null, reader = null, readerHard = null, tick = 0, scanSince = Date.now(), hinted = false;
  const confirm = confirmer({ need: 2, windowMs: 1500 }); // derselbe Code zweimal → keine Fehllesungen
  const lastFocus = document.activeElement;

  const close = () => {
    if (closed) return; closed = true;
    clearTimeout(scanTimer); ro.disconnect();
    try { stream?.getTracks().forEach(t => t.stop()); } catch { /* */ }
    document.removeEventListener('keydown', onKey);
    document.removeEventListener('visibilitychange', onVis);
    root.classList.add('out');
    document.body.classList.remove('cam-open');
    setTimeout(() => root.remove(), 180);
    lastFocus?.focus?.();
  };
  const onKey = e => { if (e.key === 'Escape') { if (!intro.hidden) hideIntro(); else close(); } };
  const onVis = () => { if (document.hidden) clearTimeout(scanTimer); else if (stream) loop(); };
  document.addEventListener('keydown', onKey);
  document.addEventListener('visibilitychange', onVis);

  const needAI = () => CAM_MODES[mode].ai && !ai;
  const setMode = (m, { intro: showI = true } = {}) => {
    mode = m;
    root.dataset.mode = m;
    root.querySelectorAll('[data-m]').forEach(b => b.setAttribute('aria-pressed', b.dataset.m === m));
    const live = !!stream && !noLive;
    $('.cam-shutter').hidden = m === 'barcode' && live;
    $('.cam-type').hidden = m !== 'barcode';
    $('.cam-shutter').disabled = needAI();
    found.hidden = true; lastFound = null;
    msg.textContent = needAI() ? 'Fotos von Essen und Nährwerttabellen gehen hier noch nicht – Barcode und Suche schon.' : !stream && !noLive ? '' : m === 'barcode' && !live ? 'Foto vom Strichcode aufnehmen – STRIVON liest ihn auf dem Gerät.' : CAM_MODES[m].hint;
    if (showI && !seen().includes(m)) showIntro();
    scanSince = Date.now(); hinted = false;
    clearTimeout(scanTimer); if (stream) loop();
  };
  const showIntro = () => {
    const m = CAM_MODES[mode];
    intro.innerHTML = `<div class="ci-card">${introArt(mode)}<h2>${esc(m.title)}</h2><p>${esc(m.text)}</p>${m.ai && !ai ? '<p class="ci-warn">Hier noch nicht möglich – Barcode und Suche gehen sofort.</p>' : ''}<button class="ci-ok" data-c="ok">Alles klar</button></div>`;
    intro.hidden = false; root.classList.add('intro');
    setTimeout(() => intro.querySelector('.ci-ok')?.focus(), 30);
  };
  const hideIntro = () => { markSeen(mode); intro.hidden = true; root.classList.remove('intro'); };

  // ---- Kamera starten
  const start = async () => {
    if (!navigator.mediaDevices?.getUserMedia) return fallback('Live-Kamera ist hier nicht verfügbar – der Auslöser öffnet die Kamera deines Geräts.');
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } } });
    } catch (e) {
      return fallback(e?.name === 'NotAllowedError' || e?.name === 'SecurityError'
        ? 'Kamera nicht freigegeben. Erlaube sie in den Browser-Einstellungen – oder nutze den Auslöser bzw. die Galerie.'
        : 'Kamera konnte nicht gestartet werden – der Auslöser öffnet die Kamera deines Geräts.');
    }
    if (closed) { stream.getTracks().forEach(t => t.stop()); return; }
    video.srcObject = stream;
    try { await video.play(); } catch { /* autoplay mit muted erlaubt */ }
    track = stream.getVideoTracks()[0];
    try { caps = track.getCapabilities?.() || {}; } catch { caps = {}; }
    root.classList.add('live');
    // Dauer-Autofokus (wo das Gerät ihn anbietet): kleine Codes auf Packungen werden sonst oft nicht scharf
    try { if (caps.focusMode?.includes?.('continuous')) await track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }); } catch { /* Gerät lehnt ab */ }
    if (caps.torch) $('[data-c=torch]').hidden = false;
    if (caps.zoom && caps.zoom.max > caps.zoom.min) {
      const cur = track.getSettings?.().zoom ?? 1;
      const opts = [0.5, 1, 2, 3].filter(z => z >= caps.zoom.min - 0.01 && z <= caps.zoom.max + 0.01);
      if (opts.length > 1) {
        const zb = $('.cam-zoom'); zb.hidden = false;
        zb.innerHTML = opts.map(z => `<button data-z="${z}" aria-pressed="${Math.abs(z - cur) < 0.05}">${z === 0.5 ? '.5' : z}×</button>`).join('');
      }
    }
    detector = await bdDetector();
    if (!detector) {
      try { Z = await loadVendor('zxing'); reader = zxReader(Z, false); readerHard = zxReader(Z, true); }
      catch { noLive = true; }
    }
    if (noLive) root.classList.add('nolive');
    setMode(mode, { intro: false });
    if (noLive && mode !== 'barcode') msg.textContent = CAM_MODES[mode].hint;
  };
  const fallback = text => { noLive = true; root.classList.add('nolive'); setMode(mode, { intro: false }); if (!needAI()) msg.textContent = text; };

  // ---- Bildausschnitt des Rahmens im Videobild (object-fit: cover)
  const crop = (pad = 0) => {
    const vw = video.videoWidth, vh = video.videoHeight;
    const r = video.getBoundingClientRect(), f = frame.getBoundingClientRect();
    const sc = Math.max(r.width / vw, r.height / vh);
    const ox = (r.width - vw * sc) / 2, oy = (r.height - vh * sc) / 2;
    let x = (f.left - r.left - ox) / sc, y = (f.top - r.top - oy) / sc, w = f.width / sc, h = f.height / sc;
    x -= w * pad; y -= h * pad; w *= 1 + 2 * pad; h *= 1 + 2 * pad;
    x = Math.max(0, x); y = Math.max(0, y); w = Math.min(vw - x, w); h = Math.min(vh - y, h);
    return { x, y, w, h };
  };
  const grab = (c, maxW) => {
    const cv = document.createElement('canvas');
    const s = Math.min(1, maxW / c.w);
    cv.width = Math.round(c.w * s); cv.height = Math.round(c.h * s);
    cv.getContext('2d').drawImage(video, c.x, c.y, c.w, c.h, 0, 0, cv.width, cv.height);
    return cv;
  };

  // ---- Live-Barcode: im Barcode-Modus im Rahmen (schnell), sonst nebenbei im ganzen Bild (langsamer).
  // Abwechselnd: Rahmen scharf, größerer Ausschnitt gründlich, Rahmen verkleinert (unscharfe/weiche Striche lesen sich
  // so oft besser) und invertiert (helle Striche auf dunkler Dose).
  const scan = async () => {
    if (!stream || video.readyState < 2 || !video.videoWidth || noLive) return null;
    const full = { x: 0, y: 0, w: video.videoWidth, h: video.videoHeight };
    const step = tick++ % 4;
    if (detector) {
      const c = mode === 'barcode' ? (step === 3 ? full : crop(step === 1 ? 0.35 : 0.12)) : full;
      const r = await detector.detect(grab(c, mode === 'barcode' ? (step === 2 ? 640 : 1280) : 960));
      return r[0] ? { text: r[0].rawValue, format: r[0].format } : null;
    }
    if (!reader) return null;
    if (mode !== 'barcode') return zxDecode(Z, reader, grab(full, 900));
    if (step === 0) return zxDecode(Z, reader, grab(crop(0.12), 1100));
    if (step === 1) return zxDecode(Z, readerHard, grab(crop(0.35), 1000), { binarizer: 'global' });
    if (step === 2) return zxDecode(Z, reader, grab(crop(0.12), 560));
    return zxDecode(Z, readerHard, grab(crop(0.12), 1000), { invert: true });
  };
  const loop = () => {
    clearTimeout(scanTimer);
    if (closed || noLive) return;
    scanTimer = setTimeout(async () => {
      if (busy || !intro.hidden) { loop(); return; }
      busy = true;
      let read = null;
      try { read = await scan(); } catch { read = null; }
      busy = false;
      if (closed) return;
      const code = read ? confirm(read.text, read.format) : null;
      if (code) return hit(code);
      if (mode === 'barcode' && !hinted && Date.now() - scanSince > 9000) {
        hinted = true; // nach einer Weile ohne Treffer: konkrete Hilfe statt weiter warten
        msg.textContent = `Klappt nicht? Etwa 10–15 cm Abstand, Code flach und gerade halten${caps.torch ? ', Licht einschalten' : ''} – oder „Nummer eintippen“.`;
      }
      loop();
    }, mode === 'barcode' ? 140 : 650);
  };
  const hit = code => {
    if (mode === 'barcode') {
      root.classList.add('ok');
      navigator.vibrate?.(30);
      msg.textContent = `Erkannt: ${code}`;
      setTimeout(() => { close(); onCode?.(code); }, 380);
      return;
    }
    if (lastFound !== code) {
      lastFound = code;
      found.innerHTML = `${SVG.barcode}<span>Barcode erkannt<br><b>${esc(code)}</b></span><button data-c="usecode">Öffnen</button>`;
      found.hidden = false;
    }
    loop();
  };

  // ---- Auslöser
  const shoot = async () => {
    if (needAI()) return;
    if (!stream) { $('[data-c=file]').click(); return; }
    root.classList.add('snap'); setTimeout(() => root.classList.remove('snap'), 220);
    const c = mode === 'meal' ? { x: 0, y: 0, w: video.videoWidth, h: video.videoHeight } : crop(0.06);
    const cv = grab(c, 2000);
    const blob = await new Promise(res => cv.toBlob(res, 'image/jpeg', 0.9));
    if (!blob) { msg.textContent = 'Foto konnte nicht aufgenommen werden.'; return; }
    const m = mode; close(); onShot?.(blob, m);
  };

  root.addEventListener('click', async e => {
    const mb = e.target.closest('[data-m]');
    if (mb) { if (mb.dataset.m === 'barcode' && onBarcodeMode) { close(); onBarcodeMode(); return; } setMode(mb.dataset.m); return; }
    const zb = e.target.closest('[data-z]');
    if (zb) { try { await track.applyConstraints({ advanced: [{ zoom: Number(zb.dataset.z) }] }); root.querySelectorAll('[data-z]').forEach(x => x.setAttribute('aria-pressed', x === zb)); } catch { /* Gerät lehnt ab */ } return; }
    const b = e.target.closest('[data-c]'); if (!b) return;
    const c = b.dataset.c;
    if (c === 'close') close();
    else if (c === 'help') showIntro();
    else if (c === 'ok') hideIntro();
    else if (c === 'shot') shoot();
    else if (c === 'manual') { close(); onManual?.(); }
    else if (c === 'usecode' && lastFound) { const code = lastFound; close(); onCode?.(code); }
    else if (c === 'torch') {
      torch = !torch;
      try { await track.applyConstraints({ advanced: [{ torch }] }); b.innerHTML = torch ? SVG.flash : SVG.flashOff; b.setAttribute('aria-label', torch ? 'Licht aus' : 'Licht an'); b.classList.toggle('on', torch); }
      catch { torch = !torch; }
    }
  });
  root.addEventListener('change', e => {
    const inp = e.target.closest('input[type=file]'); if (!inp) return;
    const file = inp.files?.[0]; inp.value = ''; if (!file) return;
    const m = mode; const fromCam = inp.dataset.c === 'file';
    close();
    if (fromCam) onShot?.(file, m); else onGallery?.(file, m);
  });

  const measure = () => { const h = $('.cam-bottom').offsetHeight; if (h) root.style.setProperty('--cam-bh', h + 'px'); };
  const ro = new ResizeObserver(measure); ro.observe($('.cam-bottom'));
  setMode(mode); measure();
  if (intro.hidden) setTimeout(() => $('[data-c=close]').focus(), 30);
  start();
  return { close };
}
