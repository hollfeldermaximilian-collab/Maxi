/*
 * Ladebalken – ein Balken für alles, was lädt (Start, Ansichten, 3D, Coach, Community, Import …).
 * Schmaler Balken in Kapselform: dunkle Spur, füllt sich von links nach rechts grün (var(--accent-fill)).
 * Erst wenn er ganz grün ist, wird der Inhalt gezeigt: Aufrufer zeigen Inhalte NACH `await bar.done()`.
 * Aussehen: css/loading.css (in index.html verlinkt).
 *
 *   import { loadingBar, withLoading, routeLoading } from './loader.js';
 *
 *   const bar = loadingBar(container, { label: 'Daten werden geladen …' });
 *   bar.set(0.4);                 // gemessener Fortschritt 0…1 (geht nur vorwärts); bar.set(0.4, 'Neuer Text')
 *   bar.creep(0.7, 1500);         // nicht messbare Phase: wandert gleichmäßig Richtung 0.7 (nie über 0.9)
 *   await bar.done();             // füllt auf 100 % und löst auf, sobald er ganz grün ist – DANN Inhalt zeigen;
 *                                 // danach blendet er sich selbst aus ({ keep: true }: bleibt stehen, z. B. #boot)
 *   bar.fail('Ehrliche Meldung', { retry: () => …, retryLabel: 'Erneut versuchen' });  // bleibt stehen
 *   bar.mount(otherContainer);    // Balken in neu gezeichnetes Markup umhängen (Zustand bleibt)
 *   bar.remove();                 // ohne Abschluss entfernen (z. B. Ansicht verlassen)
 *   bar.value                     // aktueller Stand 0…1
 *
 *   // Promise oder Funktion (bekommt den Balken für echte Schritte); bei Fehler: fail(...) und weiterwerfen
 *   const data = await withLoading(container, fetchSomething(), 'Daten werden geladen …');
 *   const data = await withLoading(container, async bar => { …; bar.set(0.5); … }, 'Lädt …', { failText: '…' });
 *
 *   // Schmaler Balken oben am Bildschirm für Seitenwechsel (main.js): erst nach 150 ms sichtbar
 *   const end = routeLoading(); try { … } finally { end(); }
 *
 * Optionen von loadingBar(container, opts):
 *   label     Text unter dem Balken ('' = ohne Text; aria-label bleibt)
 *   expect    typische Dauer in ms ohne messbaren Fortschritt (Standard 3000) – steuert nur das Kriechtempo
 *   creep     false = kein automatisches Kriechen, nur set()/done()
 *   overlay   true = deckt den Container ab (position:absolute; Container braucht position:relative)
 *   delay     ms bis der Balken sichtbar wird – schnelle Ladevorgänge blitzen nicht auf (Standard 0)
 *   compact   true = flacher Balken ohne Textzeile (z. B. in Chat-Blasen)
 *   className zusätzliche Klasse(n)
 *
 * Ehrlich: Ohne Messung kriecht der Balken gleichmäßig Richtung 90 % und bleibt dort stehen, bis done()
 * kommt – 100 % nur, wenn es wirklich fertig ist. Bei Fehlern bleibt er stehen (rot) und zeigt die Meldung.
 * prefers-reduced-motion (oder :root.reduce-motion): kein Kriechen, keine Übergänge – nur echte Schritte.
 * Enthält ein Container schon einen Balken mit data-adopt (z. B. #boot in index.html), wird dieser übernommen.
 */

const CREEP_MAX = 0.9;
const TICK = 100;

export function reducedMotion() {
  try {
    return document.documentElement.classList.contains('reduce-motion') || matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch { return false; }
}

function build(label, compact) {
  const el = document.createElement('div');
  el.className = 'ldb';
  el.innerHTML = '<div class="ldb-track"><i class="ldb-fill"></i></div>';
  if (!compact) {
    const p = document.createElement('p');
    p.className = 'ldb-label';
    el.appendChild(p);
  }
  return el;
}

/** Stand einer laufenden CSS-Animation (Start-Balken vor dem Skript) übernehmen, damit nichts zurückspringt. */
function readScale(fill) {
  try {
    const t = getComputedStyle(fill).transform;
    const m = t && t !== 'none' ? t.match(/matrix\(([^)]+)\)/) : null;
    const w = fill.getBoundingClientRect().width || fill.offsetWidth;
    if (!m || !w) return 0;
    const v = 1 + parseFloat(m[1].split(',')[4]) / w; // Füllung ist voll breit und nach links verschoben
    return Number.isFinite(v) ? Math.min(CREEP_MAX, Math.max(0, v)) : 0;
  } catch { return 0; }
}

export function loadingBar(container, opts = {}) {
  const { label = 'Wird geladen …', expect = 3000, creep: autoCreep = true, overlay = false, delay = 0, compact = false, className = '' } = opts;
  let el = container && container.querySelector ? container.querySelector(':scope > .ldb[data-adopt]') : null;
  const adopted = !!el;
  if (el) el.removeAttribute('data-adopt');
  if (!el) el = build(label, compact);
  const fill = el.querySelector('.ldb-fill');
  const labelEl = el.querySelector('.ldb-label');
  if (overlay) el.classList.add('ldb-overlay');
  if (compact) el.classList.add('ldb-compact');
  if (className) el.classList.add(...String(className).split(/\s+/).filter(Boolean));
  el.setAttribute('role', 'progressbar');
  el.setAttribute('aria-valuemin', '0');
  el.setAttribute('aria-valuemax', '100');
  el.setAttribute('aria-label', label || 'Wird geladen');

  let value = adopted ? readScale(fill) : 0;
  let ceil = autoCreep ? CREEP_MAX : 0, tau = Math.max(0.3, expect / 1000 / 2.3);
  let timer = 0, showTimer = 0, state = 'run', removed = false;
  if (adopted) el.classList.add('ldb-js'); // CSS-Vorlauf aus index.html endet, ab jetzt steuert JS

  const paint = () => {
    // Verschieben statt Stauchen: das rechte Ende bleibt eine runde Kapsel
    fill.style.transform = `translateX(${((value - 1) * 100).toFixed(2)}%)`;
    el.setAttribute('aria-valuenow', String(Math.round(value * 100)));
  };
  const setLabel = (t) => {
    if (t == null) return;
    if (labelEl) labelEl.textContent = t;
    if (t) el.setAttribute('aria-label', t);
  };
  if (!adopted || (labelEl && !labelEl.textContent)) setLabel(label);
  paint();

  const stopCreep = () => { if (timer) { clearInterval(timer); timer = 0; } };
  const startCreep = () => {
    if (timer || state !== 'run' || reducedMotion() || ceil <= value) return;
    timer = setInterval(() => {
      if (state !== 'run' || removed) { stopCreep(); return; }
      const k = 1 - Math.exp(-(TICK / 1000) / tau);
      const next = value + (ceil - value) * k;
      if (ceil - next < 0.002) { value = ceil; paint(); stopCreep(); return; }
      value = next; paint();
    }, TICK);
  };

  const show = () => { if (!removed) el.classList.add('ldb-on'); };
  if (delay > 0 && !adopted) showTimer = setTimeout(show, delay); else show();
  if (container && !adopted) container.appendChild(el);
  startCreep();

  const bar = {
    el,
    get value() { return value; },
    /** Gemessener Fortschritt (0…1). Hält das Kriechen bei diesem Wert an, bis creep() eine neue Phase ankündigt. */
    set(p, text) {
      if (state !== 'run') return bar;
      const v = Math.min(1, Math.max(0, Number(p) || 0));
      if (v > value) { value = Math.min(v, 0.999); paint(); }
      if (ceil < value) ceil = value;
      setLabel(text);
      return bar;
    },
    /** Nicht messbare Phase: gleichmäßig Richtung `to` (höchstens 90 %), ~90 % des Wegs nach `ms`. */
    creep(to = CREEP_MAX, ms = expect) {
      if (state !== 'run') return bar;
      ceil = Math.max(value, Math.min(CREEP_MAX, Number(to) || 0));
      tau = Math.max(0.3, ms / 1000 / 2.3);
      stopCreep(); startCreep();
      return bar;
    },
    /** 100 % – löst auf, sobald der Balken sichtbar ganz grün ist; blendet sich danach aus und entfernt sich. */
    done({ keep = false } = {}) {
      if (state !== 'run') return Promise.resolve();
      state = 'done';
      stopCreep();
      const visible = el.classList.contains('ldb-on') && el.isConnected;
      clearTimeout(showTimer);
      if (!visible) { if (!keep) bar.remove(); return Promise.resolve(); }
      value = 1; el.classList.add('ldb-full'); paint();
      const rm = reducedMotion();
      return new Promise((res) => {
        setTimeout(() => {
          res();
          if (keep) return;
          el.classList.add('ldb-out');
          setTimeout(() => bar.remove(), rm ? 0 : 180);
        }, rm ? 120 : 240);
      });
    },
    /** Fehler: Balken bleibt stehen (rot), Meldung wird angezeigt; optional ein Knopf zum Wiederholen. */
    fail(msg, { retry = null, retryLabel = 'Erneut versuchen' } = {}) {
      if (state === 'done' || removed) return bar;
      state = 'fail';
      stopCreep(); clearTimeout(showTimer); show();
      el.classList.add('ldb-fail');
      el.removeAttribute('aria-valuenow');
      const text = msg || 'Laden fehlgeschlagen.';
      el.setAttribute('aria-label', text);
      let p = el.querySelector('.ldb-label');
      if (!p) { p = document.createElement('p'); p.className = 'ldb-label'; el.appendChild(p); el.classList.remove('ldb-compact'); }
      p.textContent = text;
      p.setAttribute('role', 'alert');
      if (typeof retry === 'function') {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'btn small ldb-retry'; b.textContent = retryLabel;
        b.addEventListener('click', () => retry());
        el.appendChild(b);
      }
      return bar;
    },
    /** In einen (neu gezeichneten) Container umhängen; Zustand und Animation bleiben. */
    mount(target) {
      if (!removed && target && el.parentNode !== target) target.appendChild(el);
      return bar;
    },
    remove() {
      if (removed) return;
      removed = true;
      stopCreep(); clearTimeout(showTimer);
      if (state === 'run') state = 'gone';
      el.remove();
    },
  };
  return bar;
}

/**
 * Zeigt einen Balken, solange `work` (Promise oder Funktion(bar) → Promise) läuft.
 * Erfolg: Balken bis 100 %, dann Ergebnis. Fehler: Balken bleibt mit Meldung stehen, Fehler wird weitergeworfen.
 */
export async function withLoading(container, work, label = 'Wird geladen …', opts = {}) {
  const bar = loadingBar(container, { ...opts, label });
  let result;
  try {
    result = await (typeof work === 'function' ? work(bar) : work);
  } catch (e) {
    const detail = e && e.message ? String(e.message).slice(0, 160) : '';
    bar.fail(opts.failText || `Laden fehlgeschlagen${detail ? `: ${detail}` : '.'}`, { retry: opts.retry, retryLabel: opts.retryLabel });
    throw e;
  }
  await bar.done();
  return result;
}

// ---------- Seitenwechsel: ein gemeinsamer Balken oben, erst nach 150 ms sichtbar ----------
let routeBar = null, routeOpen = 0;
export function routeLoading() {
  routeOpen++;
  if (!routeBar && typeof document !== 'undefined' && document.body) {
    routeBar = loadingBar(document.body, { label: '', compact: true, delay: 150, expect: 900, className: 'ldb-top' });
    routeBar.el.setAttribute('aria-label', 'Seite wird geladen');
  }
  let ended = false;
  return () => {
    if (ended) return;
    ended = true;
    if (--routeOpen <= 0) {
      routeOpen = 0;
      const b = routeBar; routeBar = null;
      if (b) b.done();
    }
  };
}
