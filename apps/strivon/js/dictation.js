// Diktat (Sprache → Text) für alle Eingabefelder – ein Ablauf für Claude (cap.dictation) und die eigene Webseite
// (Web Speech API des Browsers). Robust gegen Browser-Eigenheiten, die die App sonst einfrieren lassen:
// – iOS Safari liefert Ergebnisse doppelt bzw. kumulativ (resultIndex falsch) → wir bauen den Text jedes Mal neu
//   auf und hängen nur Neues an, statt alles erneut anzuhängen (sonst wächst der Text quadratisch).
// – onend kommt manchmal nie → Stopp hat eine Frist und bricht danach hart ab.
// – kein automatischer Neustart, keine Warteschleifen; Oberfläche wird höchstens einmal pro Frame aktualisiert.
// – Ein Stopp-Knopf schwebt sichtbar, solange zugehört wird; Wechsel der Ansicht oder Hintergrund beendet das Diktat.

import { cap } from './platform.js';

const MAX_CHARS = 4000;
const ERR = {
  'not-allowed': 'not_granted', 'service-not-allowed': 'not_available', 'no-speech': 'no_speech', network: 'network',
  'audio-capture': 'no_mic', aborted: 'aborted', 'language-not-supported': 'not_available', 'bad-grammar': 'not_available'
};
const MSG = {
  not_granted: 'Mikrofon nicht freigegeben – du kannst weiter tippen. Freigabe in den Browser-Einstellungen.',
  dismissed: 'Mikrofon-Freigabe abgebrochen – du kannst weiter tippen.',
  not_available: 'Spracherkennung ist hier nicht verfügbar. Tipp: die Mikrofon-Taste der Handy-Tastatur im Textfeld nutzen.',
  no_speech: 'Nichts gehört – bitte nochmal versuchen.',
  network: 'Spracherkennung braucht eine Internetverbindung.',
  no_mic: 'Kein Mikrofon gefunden.',
  timeout: 'Spracherkennung hat nicht reagiert und wurde beendet. Tipp: Mikrofon-Taste der Tastatur nutzen.',
  failed: 'Spracherkennung konnte nicht starten – du kannst weiter tippen.'
};

const words = s => String(s || '').trim().split(/\s+/).filter(Boolean);
const lc = a => a.map(w => w.toLowerCase().replace(/[.,!?;:]+$/, ''));
/** Neuen Teil eines Ergebnisses bestimmen: kumulative Wiederholungen (iOS) und exakte Dubletten weglassen. */
export function newPart(heard, text) {
  const h = lc(words(heard)), t = words(text), tl = lc(t);
  if (!t.length) return '';
  if (h.length && tl.length >= h.length && h.every((w, i) => w === tl[i])) return t.slice(h.length).join(' ');
  // Ergebnis wiederholt nur das Ende des bisher Gehörten
  if (tl.length <= h.length && tl.every((w, i) => w === h[h.length - tl.length + i])) return '';
  return t.join(' ');
}

// ------------------------------------------------------------------ Web Speech API mit derselben Form wie cap.dictation
/** Adapter für die Webseite: {start, stop, onPartial, onFinal, onState} – null, wenn der Browser kein Diktat kann. */
export function webSpeech() {
  const C = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;
  if (!C) return null;
  const hs = { partial: new Set(), final: new Set(), state: new Set() };
  const on = k => fn => { hs[k].add(fn); return () => hs[k].delete(fn); };
  const emit = (k, v) => hs[k].forEach(f => { try { f(v); } catch (e) { console.error(e); } });
  let rec = null;
  return {
    web: true,
    onPartial: on('partial'), onFinal: on('final'), onState: on('state'),
    start({ continuous = true } = {}) {
      if (rec) return Promise.resolve();
      return new Promise((resolve, reject) => {
        let r;
        try { r = new C(); } catch { reject({ code: 'not_available' }); return; }
        rec = r;
        let started = false, err = null, heard = '', partial = '', done = false, stopWanted = false;
        const emitted = new Set();
        r.lang = 'de-DE'; r.continuous = continuous; r.interimResults = true; r.maxAlternatives = 1;
        r.onstart = () => { started = true; emit('state', { state: 'listening' }); resolve(); };
        r.onresult = e => {
          let interim = '';
          const res = e.results || [];
          for (let i = 0; i < res.length; i++) { // bewusst ab 0: resultIndex ist auf iOS unzuverlässig
            const x = res[i]; const t = String(x?.[0]?.transcript || '').trim(); if (!t) continue;
            if (x.isFinal) {
              if (emitted.has(i)) continue;
              emitted.add(i);
              const add = newPart(heard, t);
              if (add) { heard = `${heard} ${add}`.trim().slice(-MAX_CHARS); emit('final', { text: add }); }
            } else interim = interim ? `${interim} ${t}` : t;
          }
          partial = newPart(heard, interim);
          emit('partial', { text: partial });
        };
        r.onerror = e => { err = ERR[e?.error] || 'failed'; };
        r.onend = () => {
          if (done) return; done = true;
          if (rec === r) rec = null;
          if (partial) { emit('final', { text: partial }); partial = ''; } // iOS meldet oft nie „final“
          emit('partial', { text: '' });
          const reason = err && err !== 'aborted' ? err : stopWanted ? 'stopped' : 'ended';
          emit('state', { state: 'idle', reason });
          if (!started) reject({ code: err && err !== 'aborted' ? err : 'failed' });
          r.onresult = r.onerror = r.onend = r.onstart = null;
        };
        r._stop = () => {
          stopWanted = true;
          try { r.stop(); } catch { /* */ }
          // Manche Browser senden nach stop() nie onend → hart beenden
          setTimeout(() => { if (!done) { try { r.abort(); } catch { /* */ } setTimeout(() => { if (!done) r.onend?.(); }, 300); } }, 1800);
        };
        try { r.start(); } catch { rec = null; done = true; reject({ code: 'failed' }); }
      });
    },
    stop() {
      const r = rec; if (!r) return Promise.resolve();
      return new Promise(res => {
        const off = on('state')(({ state }) => { if (state === 'idle') { off(); res(); } });
        r._stop();
      });
    }
  };
}

/** Auf der eigenen Webseite den Browser-Adapter als cap.dictation bereitstellen (in Claude kommt er vom Host). */
export function initWebDictation() {
  if (!cap.dictation) { try { cap.dictation = webSpeech(); } catch { cap.dictation = null; } }
  return cap.dictation;
}

// ------------------------------------------------------------------ Ein Diktat-Vorgang mit Frist und Stopp-Knopf
let active = null;
const wired = new WeakSet();
export function canDictate() { return !!cap.dictation; }
export function isDictating() { return !!active; }
export function stopDictation() { active?.stop(); }

function wire(d) {
  if (wired.has(d)) return;
  wired.add(d);
  // Einmal je Fähigkeit anmelden und an den laufenden Vorgang weiterreichen – keine Handler-Stapel bei jedem Klick.
  d.onPartial?.(v => active?.partial(v?.text || ''));
  d.onFinal?.(v => active?.final(v?.text || ''));
  d.onState?.(v => active?.state(v?.state, v?.reason));
}

let styled = false;
function pill(onStop) {
  if (!styled) {
    styled = true;
    const st = document.createElement('style');
    st.textContent = `.dict-pill{position:fixed;left:50%;transform:translateX(-50%);bottom:calc(env(safe-area-inset-bottom,0px) + 96px);z-index:2000;display:flex;align-items:center;gap:10px;padding:8px 8px 8px 14px;border-radius:999px;background:var(--surface,#151515);color:var(--text,#fff);border:1px solid var(--line2,#333);box-shadow:0 6px 24px rgba(0,0,0,.35);font:600 14px var(--font,system-ui);max-width:calc(100vw - 32px)}
.dict-pill i{width:10px;height:10px;border-radius:50%;background:var(--danger,#e5484d);flex:none;animation:dictp 1.2s ease-in-out infinite}
.dict-pill span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dict-pill button{min-height:36px;padding:0 14px;border-radius:999px;border:0;background:var(--danger,#e5484d);color:#fff;font:700 14px var(--font,system-ui);cursor:pointer}
@keyframes dictp{50%{opacity:.35}}@media (prefers-reduced-motion:reduce){.dict-pill i{animation:none}}`;
    document.head.appendChild(st);
  }
  const el = document.createElement('div');
  el.className = 'dict-pill'; el.setAttribute('role', 'status');
  el.innerHTML = '<i aria-hidden="true"></i><span>Startet …</span><button type="button">Stopp</button>';
  el.querySelector('button').addEventListener('click', onStop);
  document.body.appendChild(el);
  return { text: t => { el.querySelector('span').textContent = t; }, remove: () => el.remove() };
}

/**
 * Diktat starten – direkt aus dem Klick heraus aufrufen (nichts vorher awaiten).
 * opts: button (Element oder Funktion → Element, wird markiert), onText(gesamt, {final}) laufend,
 * onDone(gesamt, grund) am Ende, base (vorhandener Text), maxMs (Höchstdauer), joiner (zwischen Sätzen),
 * once (nach dem ersten fertigen Satz bzw. kurzer Pause selbst beenden – für Befehle), silenceMs (Pause → Ende),
 * status(text|null) (Zustand selbst anzeigen; dann keine schwebende Kapsel).
 * Ein zweiter Aufruf während eines Diktats beendet das laufende (Umschalter). Gibt den Vorgang oder null zurück.
 */
export function dictate({ button = null, onText = () => {}, onDone = () => {}, base = '', maxMs = 60000, startMs = 15000, joiner = ' ', once = false, silenceMs = once ? 2500 : 0, toastFn = null, status = null } = {}) {
  if (active) { active.stop(); return null; }
  const d = cap.dictation;
  if (!d) { report('not_available', toastFn); return null; }
  wire(d);
  const btn = () => (typeof button === 'function' ? button() : button);
  let text = String(base || ''), partial = '', state = 'starting', raf = 0, finished = false;
  const sep = () => (!text || /\s$/.test(text) ? '' : /[.!?,;:]$/.test(text) ? ' ' : joiner);
  let quiet = 0;
  const heardSomething = () => { if (!silenceMs) return; clearTimeout(quiet); quiet = setTimeout(() => op.stop(), silenceMs); };
  const full = () => (partial ? text + sep() + partial : text).slice(0, MAX_CHARS);
  const paint = () => { raf = 0; try { onText(full(), { final: false }); } catch (e) { console.error(e); } };
  const schedule = () => { if (!raf) raf = requestAnimationFrame(paint); };
  const mark = on => { const b = btn(); if (b) { b.classList.toggle('primary', on); b.classList.toggle('listening', on); b.setAttribute('aria-pressed', String(on)); } };
  const timers = [];
  // status(text|null): Zustand im eigenen Eingabefeld anzeigen statt mit der schwebenden Kapsel (überdeckt sonst Felder)
  const ui = status ? { text: t => status(t), remove: () => status(null) } : pill(() => op.stop());
  if (status) status('Startet …');
  const onHide = () => { if (document.visibilityState === 'hidden') op.stop(); };
  const onNav = () => op.stop();

  function finish(reason) {
    if (finished) return; finished = true;
    timers.forEach(clearTimeout); clearTimeout(quiet);
    if (raf) cancelAnimationFrame(raf);
    if (partial) { text = (text + sep() + partial).slice(0, MAX_CHARS); partial = ''; }
    document.removeEventListener('visibilitychange', onHide);
    removeEventListener('hashchange', onNav);
    ui.remove(); mark(false);
    if (active === op) active = null;
    try { onText(text, { final: true }); } catch (e) { console.error(e); }
    try { onDone(text, reason); } catch (e) { console.error(e); }
    if (MSG[reason]) report(reason, toastFn);
  }
  const op = {
    partial(t) { if (finished) return; partial = String(t || ''); if (state === 'starting') op.state('listening'); if (partial) heardSomething(); schedule(); },
    final(t) {
      if (finished) return; const add = String(t || '').trim(); partial = '';
      if (add && text.length < MAX_CHARS) text = (text + sep() + add).slice(0, MAX_CHARS);
      schedule();
      if (add && once) op.stop(); else if (add) heardSomething();
    },
    state(s, reason) {
      if (finished) return;
      if (s === 'listening') { state = 'listening'; ui.text('Hört zu …'); mark(true); }
      else if (s === 'idle' && state !== 'starting') finish(reason === 'stopped' || reason === 'viewer_stopped' || reason === 'ended' ? 'stopped' : reason || 'stopped');
    },
    stop() {
      if (finished || state === 'stopping') return;
      const wasStarting = state === 'starting';
      state = 'stopping'; ui.text('Wird beendet …');
      if (wasStarting) { try { d.stop?.(); } catch { /* */ } finish('stopped'); return; }
      let p; try { p = d.stop?.(); } catch { p = null; }
      Promise.race([Promise.resolve(p).catch(() => {}), new Promise(r => timers.push(setTimeout(r, 2500)))]).then(() => finish('stopped'));
    }
  };
  active = op;
  mark(true);
  let p;
  try { p = d.web ? d.start({ continuous: !once }) : d.start(); } catch (e) { finish(e?.code || 'failed'); return null; }
  Promise.resolve(p).then(() => { if (!finished && state === 'starting') op.state('listening'); }, e => { if (!finished) finish(e?.code === 'not_granted' || e?.code === 'dismissed' ? e.code : (e?.code && MSG[e.code] ? e.code : 'failed')); });
  timers.push(setTimeout(() => { if (!finished && state === 'starting') { try { d.stop?.(); } catch { /* */ } finish('timeout'); } }, startMs));
  timers.push(setTimeout(() => op.stop(), maxMs));
  document.addEventListener('visibilitychange', onHide);
  addEventListener('hashchange', onNav);
  return op;
}

function report(code, toastFn) {
  const m = MSG[code]; if (!m) return;
  if (toastFn) { toastFn(m); return; }
  import('./ui.js').then(u => u.toast(m, { type: code === 'no_speech' ? 'info' : 'err' })).catch(() => {});
}
