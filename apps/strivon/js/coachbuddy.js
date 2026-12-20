// STRIVON-Coach als Figur: freigestellt (ohne Hintergrund), taucht auf jeder Seite an einer anderen sicheren Stelle auf
// (oder fest unten links / oben rechts), gibt in einer Sprechblase einen Tipp passend zur Seite (höchstens einer je
// Seite und Tag) und öffnet beim Antippen den Coach-Chat.
// Sicherheit beim Platzieren: nie über Leiste, Session-Leiste, „+“ von Essen, Eingabefeldern oder Hauptknöpfen –
// geprüft per Bounding-Box und elementsFromPoint (score()). Die Sprechblase liegt immer komplett im Bild (placeBubble()).
import { mountFigure, NAME, RATIO } from './coachfigure.js';
import { prefs, profile, mod } from './app.js';
import { store } from './store.js';
import { icon } from './ui.js';
import { localDate } from './core/util.js';
import { standalone } from './platform.js';

// Hier stört die Figur (Training läuft, Chat selbst, Anmeldung, Onboarding, Aufzeichnung)
const HIDE_ON = new Set(['coach', 'session', 'onboarding', 'welcome', 'anmelden', 'replay', 'aufzeichnen']);
const M = 10;  // Mindestabstand zum Rand (px)
const SH = 64, SW = Math.round(SH * RATIO);  // Größe der Figur (px): 58 × 64, wie ihre viewBox (360 × 400)

// Tipps je Seite – nur echte Funktionen. needs: Ansicht muss existieren; web: nur Webseiten-Version.
const TIPS = {
  today: [
    { t: 'Unter „Dein Start“ siehst du deine nächsten Schritte – ein Tipp bringt dich direkt hin.' },
    { t: 'Frag mich alles zur App oder lass dir einen Trainingsplan bauen – tipp mich einfach an.' },
    { t: 'Oben rechts auf deinem Buchstaben findest du Profil, Konto und Einstellungen.' }
  ],
  training: [
    { t: 'Mit ▶ bei einem Tag startest du das Training und trägst Sätze, Wiederholungen und Gewicht live ein.' },
    { t: 'Unter „Details & bearbeiten“ ersetzt du Übungen oder legst einen Tag auf einen anderen Wochentag.' },
    { t: 'Unter „Neu & Werkzeuge“ baust du dein eigenes Workout.', needs: 'workout' }
  ],
  nutrition: [
    { t: 'Mit dem grünen + trägst du Essen ein – per Suche, Barcode oder Kamera.' },
    { t: 'Wasser geht ganz schnell: einfach auf „+250 ml“ tippen.' },
    { t: 'Nahrungsergänzung abhaken und dich ans Nehmen erinnern lassen: unter „Einrichten“.' }
  ],
  history: [{ t: 'Tippe eine Einheit an – dann siehst du alle Sätze und Details.' }],
  community: [{ t: 'Mit einem Anzeigenamen finden dich deine Freunde – dann könnt ihr gemeinsam Challenges machen.' }],
  library: [{ t: 'Tippe eine Übung an: Anleitung und Muskelfigur in 3D.' }],
  recipes: [{ t: 'Eigene Rezepte rechnen die Nährwerte pro Portion aus – inklusive Einkaufsliste.' }],
  health: [{ t: 'Hier trägst du Schlaf, Ruhepuls, Gewicht und mehr ein.' }, { t: 'Werte aus Apple Health kannst du automatisch übernehmen.', needs: 'applehealth', web: true }],
  profile: [{ t: 'In den Einstellungen kannst du mich ausblenden oder mir einen festen Platz geben.' }],
  analysis: [{ t: 'Hier siehst du, welche Muskeln du wie oft trainierst, und deine Bestleistungen.' }]
};

// Auftritt je Seite: vom Rand hereinhüpfen, hochploppen oder hereinschwingen
const ENTER = { today: 'pop', training: 'hop', nutrition: 'swing', history: 'hop', community: 'pop', library: 'swing', recipes: 'pop', health: 'swing', profile: 'hop', analysis: 'pop', einstellungen: 'swing', help: 'hop' };
const KINDS = ['hop', 'pop', 'swing'];
const enterKind = name => ENTER[name] || KINDS[[...(name || '')].reduce((a, c) => a + c.charCodeAt(0), 0) % KINDS.length];
// Ankerpunkte; bl und tr sind die Basis (und die festen Plätze)
const ANCHORS = ['bl', 'bl-hi', 'tl', 'tr', 'rm', 'br'];
// Darf nie verdeckt werden …
const HARD = 'input, textarea, select, [contenteditable="true"], .btn.primary, .es-fab, .nav, .sessionbar, .pwabar, .coach-form';
// … und möglichst auch nichts anderes Antippbares
const SOFT = 'button, a[href], .chip, [role="button"], label, summary';

let root = null, bubble = null, figBox = null, fig = null, cur = null, safe = { t: 0, r: 0, b: 0, l: 0 }, hasRoute = () => true;
let tipTimer = 0, talkTimer = 0, animTimer = 0, scrollTimer = 0, seq = 0, lastMove = 0;
let anchor = null, side = 'top', touring = false, shownPos = null, bubbleY = 0;
let last = (() => { try { return sessionStorage.getItem('strivon:coach-pos'); } catch { return null; } })();

const tipKey = 'strivon:coach-tips';
function seenToday() {
  try { const v = JSON.parse(localStorage.getItem(tipKey) || 'null'); return v?.d === localDate() ? v : { d: localDate(), seen: [] }; } catch { return { d: localDate(), seen: [] }; }
}
function markSeen(name) { try { const v = seenToday(); if (!v.seen.includes(name)) v.seen.push(name); localStorage.setItem(tipKey, JSON.stringify(v)); } catch { /* privat */ } }

function pickTip(name) {
  const list = (TIPS[name] || []).filter(x => (!x.needs || hasRoute(x.needs)) && (!x.web || standalone()));
  if (!list.length || seenToday().seen.includes(name)) return null;
  const day = Math.floor(Date.parse(localDate()) / 864e5);
  return list[day % list.length];
}

const enabled = () => !!profile() && mod('coach') && prefs().coachBuddy !== false;
/** Position aus den Einstellungen: 'auto' (wechselnd, Standard), 'bl' (fest unten links), 'tr' (fest oben rechts) */
const posPref = () => { const p = prefs().coachPos; return p === 'bl' || p === 'tr' ? p : 'auto'; };
const reduced = () => document.documentElement.classList.contains('reduce-motion') || matchMedia('(prefers-reduced-motion: reduce)').matches;
const overlayOpen = () => !!document.querySelector('#overlay:not([hidden])');

function readSafe() {
  const p = document.createElement('div');
  p.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)';
  document.body.appendChild(p);
  const cs = getComputedStyle(p);
  safe = { t: parseFloat(cs.paddingTop) || 0, r: parseFloat(cs.paddingRight) || 0, b: parseFloat(cs.paddingBottom) || 0, l: parseFloat(cs.paddingLeft) || 0 };
  p.remove();
}

function keyboardOpen() {
  const a = document.activeElement;
  const editable = a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) && !/^(checkbox|radio|button|range|submit)$/.test(a.type || '');
  const vv = window.visualViewport;
  return !!editable && !!vv && vv.height < window.innerHeight - 120;
}

function ensure() {
  if (root) return;
  readSafe();
  root = document.createElement('div');
  root.id = 'coachbuddy'; root.className = 'cb'; root.hidden = true;
  root.innerHTML = `<button type="button" class="cb-fig" aria-label="${NAME} – öffnen: frag mich zur App oder zu deinem Training"></button>`;
  figBox = root.firstElementChild;
  bubble = document.createElement('div');
  bubble.id = 'coachbubble'; bubble.className = 'cb-bubble'; bubble.hidden = true;
  bubble.setAttribute('role', 'status'); bubble.setAttribute('aria-live', 'polite');
  bubble.innerHTML = `<button type="button" class="cb-say"><b class="cb-name">Strivon · dein STRIVON-Coach</b><span class="cb-text"></span></button><button type="button" class="cb-x" aria-label="Tipp ausblenden">${icon('x')}</button><i class="cb-arrow" aria-hidden="true"></i>`;
  document.body.append(root, bubble);
  // Die Figur wird einmal eingehängt und bleibt; Auftritt/Abgang macht der Wrapper (.cb), nicht die Figur
  fig = mountFigure(figBox, { deco: true });
  figBox.addEventListener('click', () => openCoachChat());
  bubble.querySelector('.cb-say').addEventListener('click', () => openCoachChat());
  bubble.querySelector('.cb-x').addEventListener('click', () => { hideBubble(); figBox.focus({ preventScroll: true }); });
  const re = () => { readSafe(); syncKeyboard(); if (!root.hidden && anchor && !touring) { place(anchor); recheck(); } if (!bubble.hidden) placeBubble(); };
  addEventListener('resize', re);
  addEventListener('orientationchange', () => setTimeout(re, 250));
  window.visualViewport?.addEventListener('resize', re);
  window.visualViewport?.addEventListener('scroll', () => { if (!bubble.hidden) placeBubble(); });
  // Beim Scrollen kann etwas Wichtiges unter die Figur rutschen → dann hüpft sie weiter (nur bei „wechselnd“)
  addEventListener('scroll', () => {
    if (!bubble.hidden && Math.abs(scrollY - bubbleY) > 160) hideBubble(); // weitergescrollt: Tipp gelesen
    clearTimeout(scrollTimer); scrollTimer = setTimeout(recheck, 280);
  }, { passive: true });
  // Woanders getippt: Tipp ausblenden (der Tipp blockiert nichts dauerhaft)
  document.addEventListener('pointerdown', e => { if (!bubble.hidden && !bubble.contains(e.target) && !root.contains(e.target)) hideBubble(); }, true);
  document.addEventListener('focusin', () => setTimeout(syncKeyboard, 350));
  document.addEventListener('focusout', () => setTimeout(syncKeyboard, 350));
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !bubble.hidden && !overlayOpen()) hideBubble(); });
  // Einstellungen (auch per Sync von einem anderen Gerät): ein-/ausblenden, Platz wechseln
  store.on(c => { if (c === 'meta' || c === '*') refresh(); });
  // Session-Leiste, Sheet oder Leiste erscheint/verschwindet → Platz prüfen bzw. Blase ausblenden
  const mo = new MutationObserver(() => {
    if (overlayOpen()) { hideBubble(); return; }
    if (!root.hidden && anchor && !touring) { place(anchor); recheck(true); }
    if (!bubble.hidden) placeBubble();
  });
  for (const id of ['sessionbar', 'overlay', 'nav']) { const el = document.getElementById(id); if (el) mo.observe(el, { attributes: true, attributeFilter: ['hidden'] }); }
}

function syncKeyboard() { if (!root) return; root.classList.toggle('cb-kb', keyboardOpen()); if (root.classList.contains('cb-kb')) hideBubble(); }
let placeRaf = 0;
function placeSoon() { cancelAnimationFrame(placeRaf); placeRaf = requestAnimationFrame(() => { if (!bubble.hidden) placeBubble(); }); }

// ------------------------------------------------------------------ Platz finden
/** Sichtbarer Bereich, in dem die Figur stehen darf (über der Leiste, neben der Seitenleiste, in der Safe-Area). */
function area() {
  const vv = window.visualViewport;
  const vx = vv ? vv.offsetLeft : 0, vy = vv ? vv.offsetTop : 0;
  const vw = vv ? vv.width : innerWidth, vh = vv ? vv.height : innerHeight;
  const desk = innerWidth >= 900;
  const nav = document.getElementById('nav'); const nr = nav && !nav.hidden ? nav.getBoundingClientRect() : null;
  const sb = document.getElementById('sessionbar'); const sr = sb && !sb.hidden ? sb.getBoundingClientRect() : null;
  let bottom = vy + vh - M - safe.b;
  if (!desk && nr?.height) bottom = Math.min(bottom, nr.top - M);
  if (sr?.height) bottom = Math.min(bottom, sr.top - M);
  const left = vx + M + safe.l + (desk && nr?.width ? nr.right : 0);
  const right = vx + vw - M - safe.r;
  const top = vy + M + safe.t;
  const head = document.querySelector('#main .view .pagehead');
  const hb = head?.getBoundingClientRect();
  const headB = hb && hb.bottom > top ? Math.min(hb.bottom + 8, top + 140) : top + 70;
  return { left, right, top, bottom, headB, vx, vy, vw, vh };
}

function anchorXY(a, g) {
  let x, y;
  if (a === 'bl') { x = g.left; y = g.bottom - SH; }
  else if (a === 'bl-hi') { x = g.left; y = g.bottom - SH - 130; }
  else if (a === 'tl') { x = g.left; y = g.headB; }
  else if (a === 'tr') { x = g.right - SW; y = g.top; }
  else if (a === 'rm') { x = g.right - SW; y = g.vy + g.vh * 0.42 - SH / 2; }
  else { x = g.right - SW; y = g.bottom - SH; } // br
  return [Math.round(Math.min(Math.max(x, g.left), g.right - SW)), Math.round(Math.min(Math.max(y, g.top), Math.max(g.top, g.bottom - SH)))];
}

const overlaps = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
/** Wie viel Wichtiges läge unter der Figur? hard: Leiste, Eingabe, Hauptknopf …; soft: sonstige Knöpfe/Links; text: Überschriften und Text. */
const hasText = el => [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
function score(x, y) {
  let hard = 0, soft = 0, text = 0;
  const r = { left: x, top: y, right: x + SW, bottom: y + SH };
  for (const el of document.querySelectorAll('#nav, #sessionbar, .es-fab, .pwabar')) {
    if (el.hidden) continue;
    const b = el.getBoundingClientRect();
    if (b.width && b.height && overlaps(r, b)) hard++;
  }
  for (const fx of [0.2, 0.5, 0.8]) for (const fy of [0.2, 0.5, 0.8]) {
    const hit = document.elementsFromPoint(x + SW * fx, y + SH * fy).find(e => !root.contains(e) && !bubble.contains(e) && e !== document.body && e !== document.documentElement);
    if (!hit) continue;
    if (hit.closest(HARD)) hard++; else if (hit.closest(SOFT)) soft++;
    else if (hit.closest('h1, h2, h3, .pagehead')) text += 2; else if (hasText(hit)) text++;
  }
  return { hard, soft, text };
}

/** Läge unter diesem Rechteck ein Eingabefeld, Hauptknopf, die Leiste …? (für die Sprechblase) */
function covers(x, y, w, h) {
  for (const fx of [0.1, 0.4, 0.6, 0.9]) for (const fy of [0.15, 0.5, 0.85]) {
    const hit = document.elementsFromPoint(x + w * fx, y + h * fy).find(e => !root.contains(e) && !bubble.contains(e) && e !== document.body && e !== document.documentElement);
    if (hit?.closest(HARD)) return true;
  }
  return false;
}

/** Neuen Platz wählen: bei „wechselnd“ nie zweimal hintereinander derselbe, bevorzugt einer, der nichts verdeckt. */
function chooseAnchor(withTip = false) {
  const p = posPref();
  if (p !== 'auto') return p;
  const g = area();
  // Kosten: Figur über Wichtigem (hart) ≫ kommende Sprechblase über Eingabe/Hauptknopf ≫ Figur über sonstigen Knöpfen
  const cands = ANCHORS.filter(a => a !== last).map(a => {
    const [x, y] = anchorXY(a, g), sc = score(x, y);
    let cost = sc.hard * 100 + sc.soft * 3 + sc.text; // Text (v. a. Überschriften) möglichst frei lassen
    if (withTip) { // ungefähre Lage der Blase (wie placeBubble: unten → darüber, oben → darunter)
      const bw = Math.min(320, g.right - g.left), bh = 96, low = y + SH / 2 > g.vy + g.vh / 2;
      const bx = Math.min(Math.max(x + SW / 2 > g.vx + g.vw / 2 ? x + SW - bw + 6 : x - 6, g.left), g.right - bw);
      const by = Math.min(Math.max(low ? y - 12 - bh : y + SH + 12, g.top), g.bottom - bh);
      if (covers(bx, by, bw, bh)) cost += 30;
    }
    return { a, cost };
  });
  const min = Math.min(...cands.map(c => c.cost));
  const pool = cands.filter(c => c.cost === min);
  return pool[Math.floor(Math.random() * pool.length)]?.a || 'bl';
}

function place(a) {
  root.classList.remove('cb-away');
  const g = area();
  const [x, y] = anchorXY(a, g);
  root.style.left = `${x}px`; root.style.top = `${y}px`;
  root.dataset.a = a;
  // Rechte Bildhälfte (für die Einflug-Drehung beim Auftritt)
  root.classList.toggle('cb-flip', x + SW / 2 > g.vx + g.vw / 2);
  anchor = a;
}

// ------------------------------------------------------------------ Auftritt & Abgang
const ANIM_CLASSES = ['cb-enter', 'cb-out', 'cb-hop', 'cb-pop', 'cb-swing', 'cb-fade'];
function clearAnim() { clearTimeout(animTimer); root.classList.remove(...ANIM_CLASSES); }

/** Figur an neuem Platz animiert auftauchen lassen; then() nach dem Auftritt. */
function appear(kind, then, withTip = false) {
  const my = ++seq;
  const show = () => {
    if (my !== seq) return;
    const a = chooseAnchor(withTip);
    last = a; try { sessionStorage.setItem('strivon:coach-pos', a); } catch { /* privat */ }
    clearAnim();
    place(a);
    shownPos = posPref();
    const g = area(), x = parseFloat(root.style.left), y = parseFloat(root.style.top);
    // Hereinhüpfen vom nächsten Rand (links/rechts/oben)
    const dl = x - g.vx, dr = g.vx + g.vw - x - SW, dt = y - g.vy;
    const fromTop = dt < Math.min(dl, dr);
    root.style.setProperty('--cb-fx', fromTop ? '0px' : `${dl <= dr ? -(dl + SW + 8) : dr + SW + 8}px`);
    root.style.setProperty('--cb-fy', fromTop ? `${-(dt + SH + 8)}px` : '0px');
    root.style.setProperty('--cb-rot', root.classList.contains('cb-flip') ? '75deg' : '-75deg');
    const k = reduced() ? 'fade' : kind;
    root.hidden = false;
    void root.offsetWidth;
    root.classList.add('cb-enter', `cb-${k}`);
    fig?.set('idle');
    animTimer = setTimeout(() => { if (my !== seq) return; clearAnim(); then?.(); }, { hop: 760, pop: 560, swing: 720, fade: 360 }[k] || 600);
  };
  // Wechselnd: erst weg, dann woanders auftauchen. Fest: am selben Platz neu auftreten (kein Springen des Layouts).
  if (!root.hidden && posPref() === 'auto') leave(show, my); else show();
}

/** Figur animiert verschwinden lassen. */
function leave(then, my = ++seq) {
  hideBubble();
  if (root.hidden) { then?.(); return; }
  clearAnim();
  root.classList.add('cb-out', reduced() ? 'cb-fade' : 'cb-pop');
  animTimer = setTimeout(() => { if (my !== seq) return; clearAnim(); root.hidden = true; then?.(); }, 220);
}

/** Nach dem Auftritt: winken oder zur Seite zeigen. */
function gesture() {
  if (root.hidden) return;
  const a = root.dataset.a;
  // Oben: winken. Sonst abwechselnd winken oder „anpfeifen“ (Arm hoch, zeigt nach oben)
  clearTimeout(talkTimer);
  fig?.set(a === 'tr' || a === 'tl' || Math.random() < 0.5 ? 'hallo' : 'pfeift', 1800);
}

const shouldShow = () => enabled() && cur && !HIDE_ON.has(cur) && !touring && !document.getElementById('nav')?.hidden;
const introPending = () => cur === 'today' && !store.meta('coachIntro', null)?.done;
/** Platz am Seitenende (und bei „fest oben rechts“ oben), damit die Figur nichts dauerhaft verdeckt */
function syncBody() {
  const on = enabled() && cur && !HIDE_ON.has(cur);
  document.body.classList.toggle('cb-on', !!on);
  document.body.classList.toggle('cb-fixtr', !!on && posPref() === 'tr');
}

/** Einstellungen geändert: ein-/ausblenden oder (bei neuem Platz-Modus) neu auftauchen. */
function refresh() {
  if (!root || touring) return;
  syncBody();
  if (introPending()) return;
  const want = shouldShow();
  if (!want && !root.hidden) leave();
  else if (want && (root.hidden || shownPos !== posPref())) appear('pop', gesture);
}

/** Beim Scrollen/Ändern der Größe: liegt jetzt etwas Wichtiges darunter, weiterhüpfen (nur bei „wechselnd“). */
function recheck(force = false) {
  if (!root || root.hidden || touring || root.classList.contains('cb-enter') || root.classList.contains('cb-out')) return;
  // Fester Platz: liegt etwas Wichtiges darunter, tritt die Figur zur Seite (blendet aus), bis der Platz wieder frei ist
  if (posPref() !== 'auto') { const away = score(parseFloat(root.style.left), parseFloat(root.style.top)).hard > 0; root.classList.toggle('cb-away', away); if (away) hideBubble(); return; }
  if (!force && Date.now() - lastMove < 2500) return;
  if (!score(parseFloat(root.style.left), parseFloat(root.style.top)).hard) return;
  lastMove = Date.now();
  appear('hop', gesture);
}

/** Nach jedem Seitenwechsel aus main.js aufgerufen. */
export function updateBuddy(route, opts = {}) {
  if (opts.hasRoute) hasRoute = opts.hasRoute;
  ensure();
  cur = route?.name || null;
  clearTimeout(tipTimer);
  hideBubble();
  syncBody();
  if (!shouldShow()) { leave(); return; }
  // Erstes Öffnen von „Start“ nach dem Onboarding: Einführung (eigene große Figur) statt Tipp
  if (introPending()) {
    leave();
    tipTimer = setTimeout(() => { if (cur === 'today' && enabled()) import('./coachtour.js').then(m => m.startTour({ auto: true })); }, 600);
    return;
  }
  // Gesperrte Bereiche (Premium-Seite statt Inhalt): kein Tipp zu Funktionen, die gerade nicht sichtbar sind
  const locked = document.querySelector('#main > .view')?.dataset.view === 'paywall';
  const tip = locked ? null : pickTip(cur);
  const name = cur;
  appear(enterKind(cur), () => {
    if (tip && cur === name) tipTimer = setTimeout(() => { if (cur === name && !root.hidden) showTip(tip.t, name); }, 250);
    else gesture();
  }, !!tip);
}

/** Sprechblase mit Text zeigen (z. B. auch nach einer Aktion). */
export function showTip(text, name = cur) {
  ensure();
  if (root.hidden || overlayOpen() || root.classList.contains('cb-kb')) return;
  bubble.querySelector('.cb-text').textContent = text;
  bubble.hidden = false; bubbleY = scrollY;
  bubble.classList.remove('cb-in');
  placeBubble();
  void bubble.offsetWidth; bubble.classList.add('cb-in');
  if (name) markSeen(name);
  // Erst winken, dann „sprechen“, solange man den Tipp liest; danach wieder ruhig
  const cheering = fig?.mood === 'jubelt';
  if (!cheering) fig?.set('hallo');
  clearTimeout(talkTimer);
  talkTimer = setTimeout(() => { fig?.talk(true); talkTimer = setTimeout(() => { fig?.talk(false); fig?.set('idle'); }, 2200); }, cheering ? 2200 : 1300);
}

export function hideBubble() {
  if (!bubble || bubble.hidden) return;
  bubble.hidden = true; bubble.classList.remove('cb-in');
  clearTimeout(talkTimer);
  fig?.set('idle');
}

/** Blase an die Figur hängen und in den sichtbaren Bereich klemmen; der Pfeil zeigt immer auf die Figur. */
export function placeBubble() {
  if (!bubble || bubble.hidden || root.hidden) return;
  const vv = window.visualViewport;
  const vx = vv ? vv.offsetLeft : 0, vy = vv ? vv.offsetTop : 0;
  const vw = vv ? vv.width : window.innerWidth, vh = vv ? vv.height : window.innerHeight;
  const L = vx + M + safe.l, R = vx + vw - M - safe.r, T = vy + M + safe.t, B = vy + vh - M - safe.b;
  bubble.style.maxWidth = `${Math.max(160, Math.min(320, R - L))}px`;
  bubble.style.maxHeight = `${Math.max(80, B - T)}px`;
  bubble.style.left = '0px'; bubble.style.top = '0px';
  const f = figBox.getBoundingClientRect();
  const w = bubble.offsetWidth, h = bubble.offsetHeight, G = 12;
  const fx = f.left + f.width / 2, fy = f.top + f.height / 2;
  const onRight = fx > vx + vw / 2, low = fy > vy + vh / 2;
  const fits = { top: f.top - G - h >= T, bottom: f.bottom + G + h <= B, right: f.right + G + w <= R, left: f.left - G - w >= L };
  const vert = low ? ['top', 'bottom'] : ['bottom', 'top'];
  const horiz = onRight ? ['left', 'right'] : ['right', 'left'];
  const order = root.dataset.a === 'rm' ? [...horiz, ...vert] : [...vert, ...horiz];
  const at = sd => {
    let x, y;
    if (sd === 'top' || sd === 'bottom') { x = onRight ? f.right - w + 6 : f.left - 6; y = sd === 'top' ? f.top - G - h : f.bottom + G; }
    else { x = sd === 'right' ? f.right + G : f.left - G - w; y = fy - h / 2; }
    return [Math.min(Math.max(x, L), Math.max(L, R - w)), Math.min(Math.max(y, T), Math.max(T, B - h))];
  };
  // Erste passende Seite, die kein Eingabefeld / keinen Hauptknopf verdeckt; sonst die erste passende
  const cands = order.filter(sd => fits[sd]).map(sd => ({ sd, xy: at(sd) }));
  const pick = cands.find(c => !covers(c.xy[0], c.xy[1], w, h)) || cands[0] || { sd: order[0], xy: at(order[0]) };
  side = pick.sd;
  const [x, y] = pick.xy;
  bubble.style.left = `${Math.round(x)}px`; bubble.style.top = `${Math.round(y)}px`;
  bubble.dataset.side = side;
  const ax = Math.min(Math.max(fx - x, 18), w - 18), ay = Math.min(Math.max(fy - y, 16), h - 16);
  bubble.style.setProperty('--cb-ax', `${Math.round(ax)}px`);
  bubble.style.setProperty('--cb-ay', `${Math.round(ay)}px`);
}

/** Coach-Chat als Blatt öffnen, ohne die Seite zu verlassen. ask: Frage, die sofort gestellt wird. */
export async function openCoachChat({ ask = '' } = {}) {
  hideBubble();
  const [{ openSheet }, { coach }] = await Promise.all([import('./ui.js'), import('./views/coach.js')]);
  let off = null;
  const sh = openSheet('<div class="coach-sheet"></div>', { title: 'STRIVON-Coach', onClose: () => { try { off?.(); } catch { /* */ } } });
  off = coach(sh.el.querySelector('.coach-sheet'), null, { compact: true, ask });
  if (!ask && matchMedia('(min-width: 900px)').matches) setTimeout(() => sh.el.querySelector('#ci')?.focus(), 60);
}

// ------------------------------------------------------------------ für die Einführung (coachtour.js)
/** Während der Einführung die kleine Figur ausblenden (die Tour hat ihre eigene große Figur). */
export function setTouring(on) {
  touring = !!on;
  if (!root) return;
  if (touring) { seq++; clearAnim(); hideBubble(); root.hidden = true; }
  else if (shouldShow() && root.hidden) appear('pop');
}
/** Für den letzten Tour-Schritt: Figur ohne Animation an ihren Basis-Platz stellen und ihre Lage liefern. */
export function buddySpot() {
  ensure();
  if (!enabled()) return null;
  seq++; clearAnim();
  place(posPref() === 'tr' ? 'tr' : 'bl');
  last = anchor; shownPos = posPref();
  root.hidden = false;
  fig?.set('hallo');
  return figBox.getBoundingClientRect();
}
/** Figur kurz jubeln lassen (z. B. nach der Einführung). */
export function cheer() { if (fig && root && !root.hidden) fig.set('jubelt', 2200); }
