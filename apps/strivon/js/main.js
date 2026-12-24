// Einstieg: Boot, Navigation (Kap. 3), Hash-Router, Session-Leiste, Sync-Status.

import { store, COLLS } from './store.js';
import { cap, initCapabilities, onCap } from './platform.js';
import { app, loadCatalog, profile, activeSession, prefs, applyA11y, applyTheme, vname } from './app.js';
import { icon, esc, WORDMARK, toast, confirmDialog } from './ui.js';
import { fmtDuration } from './core/units.js';
import { sessionDurationSec } from './core/stats.js';
import { initPWA } from './pwa.js';
import { isNative, initNative, hideSplash, haptic } from './native.js';
import { loadingBar, routeLoading, reducedMotion } from './loader.js';
import { hasAccount } from './views/account.js';
import { updateBuddy } from './coachbuddy.js';

const VIEWS = {
  onboarding: () => import('./views/onboarding.js').then(m => m.onboarding),
  anmelden: () => import('./views/account.js').then(m => m.loginView),
  konto: () => import('./views/account.js').then(m => m.accountView),
  today: () => import('./views/today.js').then(m => m.today),
  calendar: () => import('./views/today.js').then(m => m.calendar),
  training: () => import('./views/training.js').then(m => m.trainingHub),
  history: () => import('./views/training.js').then(m => m.historyView),
  hist: () => import('./views/training.js').then(m => m.sessionDetail),
  analysis: () => import('./views/training.js').then(m => m.analysis),
  library: () => import('./views/exercise.js').then(m => m.library),
  ex: () => import('./views/exercise.js').then(m => m.exerciseDetail),
  session: () => import('./views/session.js').then(m => m.liveSession),
  replay: () => import('./views/session.js').then(m => m.replay),
  rekorde: () => import('./views/rekorde.js').then(m => m.rekordeView),
  nutrition: () => import('./views/nutrition.js').then(m => m.nutrition),
  recipes: () => import('./views/nutrition.js').then(m => m.recipesView),
  einkauf: () => import('./views/einkauf.js').then(m => m.einkauf),
  endurance: () => import('./views/endurance.js').then(m => m.endurance),
  act: () => import('./views/endurance.js').then(m => m.activityDetail),
  health: () => import('./views/health.js').then(m => m.health),
  // Gesundheit: Erholung, Schlaf, Körpermaße, Schritte, Monatsbericht
  erholung: () => import('./views/erholung.js').then(m => m.erholungView),
  schlaf: () => import('./views/schlaf.js').then(m => m.schlafView),
  masse: () => import('./views/masse.js').then(m => m.masseView),
  schritte: () => import('./views/schritte.js').then(m => m.schritteView),
  monatsbericht: () => import('./views/monatsbericht.js').then(m => m.monatsberichtView),
  coach: () => import('./views/coach.js').then(m => m.coach),
  community: () => import('./views/community.js').then(m => m.community),
  chat: () => import('./views/chat.js').then(m => m.chatView),
  profile: () => import('./views/profile.js').then(m => m.profileView),
  einstellungen: () => import('./views/profile.js').then(m => m.settings),
  privacy: () => import('./views/profile.js').then(m => m.privacy),
  progress: () => import('./views/profile.js').then(m => m.progress),
  help: () => import('./views/profile.js').then(m => m.help),
  install: () => import('./views/profile.js').then(m => m.install),
  // Trainings-Extras (views/tools.js, views/skills.js)
  timer: () => import('./views/tools.js').then(m => m.timerView),
  orte: () => import('./views/tools.js').then(m => m.placesView),
  ziele: () => import('./views/tools.js').then(m => m.goalsView),
  monat: () => import('./views/tools.js').then(m => m.monthView),
  cooldown: () => import('./views/tools.js').then(m => m.cooldownView),
  skills: () => import('./views/skills.js').then(m => m.skillsView),
  skill: () => import('./views/skills.js').then(m => m.skillView),
  // Plan übernehmen & Laufziel (views/planimport.js, views/rungoal.js)
  planimport: () => import('./views/planimport.js').then(m => m.planImportView),
  laufziel: () => import('./views/rungoal.js').then(m => m.runGoalView),
  // Zusammenhänge & Zyklus (views/insights.js)
  zusammenhaenge: () => import('./views/insights.js').then(m => m.insightsView),
  zyklus: () => import('./views/insights.js').then(m => m.cycleView),
  // Coach-Extras & Essensideen (views/coachx.js, views/nutri-ai.js)
  wochenfazit: () => import('./views/coachx.js').then(m => m.weeklyView),
  mitteilungen: () => import('./views/mitteilungen.js').then(m => m.mitteilungenView),
  technik: () => import('./views/coachx.js').then(m => m.techView),
  essensplan: () => import('./views/nutri-ai.js').then(m => m.mealPlanView),
  // Training nach Sportart, eigene Workouts & Übungen (views/sport.js)
  sport: () => import('./views/sport.js').then(m => m.sportView),
  workout: () => import('./views/sport.js').then(m => m.workoutEditor),
  // Verbundene Apps (views/connections.js)
  verbindungen: () => import('./views/connections.js').then(m => m.connectionsView),
  applehealth: () => import('./views/applehealth.js').then(m => m.appleHealthView),
  // Admin-Kennzahlen (nur mit Admin-Recht; erreichbar über Profil, nicht über die Leiste)
  admin: () => import('./views/admin.js').then(m => m.adminView)
};
// Routen ohne Profil erreichbar
const PUBLIC = new Set(['onboarding', 'anmelden', 'konto', 'library', 'ex', 'help', 'install']);
// Ohne Konto nur: Anmelden (der Start der App), Hilfe (Impressum/Datenschutz), Installationsanleitung der Web-Version
const NO_ACCOUNT = new Set(['anmelden', 'help', 'install']);
// Untere Leiste: fünf Reiter, „Essen“ in der Mitte. Kein Plus-Knopf – Essen erfassen läuft über den Essen-Reiter.
const NAV = [
  { r: 'today', label: 'Start', ic: 'home', match: ['today', 'calendar', 'profile', 'einstellungen', 'privacy', 'progress', 'help', 'install', 'monat', 'zusammenhaenge', 'zyklus', 'verbindungen', 'applehealth', 'konto', 'health', 'erholung', 'schlaf', 'masse', 'schritte', 'monatsbericht', 'coach', 'wochenfazit', 'mitteilungen', 'admin'] },
  { r: 'training', label: 'Training', ic: 'dumbbell', match: ['training', 'analysis', 'library', 'ex', 'session', 'replay', 'timer', 'orte', 'ziele', 'cooldown', 'skills', 'skill', 'planimport', 'laufziel', 'sport', 'workout', 'endurance', 'technik', 'rekorde'] },
  { r: 'nutrition', label: 'Essen', ic: 'cutlery', match: ['nutrition', 'recipes', 'essensplan', 'einkauf'] },
  { r: 'history', label: 'Verlauf', ic: 'clock', match: ['history', 'hist', 'act'] },
  { r: 'community', label: 'Freunde', ic: 'users', match: ['community', 'chat'] }
];
const SUBNAV = [
  { r: 'endurance', label: 'Ausdauer', ic: 'run' }, { r: 'health', label: 'Gesundheit', ic: 'heart' },
  { r: 'coach', label: 'Coach', ic: 'chat' }, { r: 'calendar', label: 'Kalender', ic: 'calendar' }, { r: 'library', label: 'Übungen', ic: 'cube' },
  { r: 'profile', label: 'Profil', ic: 'user' }
];

let cleanup = null, current = null, renderToken = 0, shownView = '';
/** Erste Ansicht: ohne Konto die Anmeldung, ohne Profil die Einrichtung, sonst Heute. */
const startRoute = () => !hasAccount() ? 'anmelden' : profile() ? 'today' : 'onboarding';

function parseHash() {
  const h = decodeURIComponent(location.hash.slice(1));
  if (!h) { const start = startRoute(); history.replaceState(null, '', `${location.pathname}${location.search}#${start}`); return { name: start, param: null }; }
  const i = h.search(/[-/]/); // #ansicht-param und #ansicht/param
  const name = i > 0 && VIEWS[h.slice(0, i)] && !VIEWS[h] ? h.slice(0, i) : h;
  const param = name === h ? null : h.slice(name.length + 1);
  if (VIEWS[name]) return { name, param };
  const start = startRoute(); // alte/unbekannte Adresse (z. B. #welcome, #premium) → Start, auch in der Adresszeile
  history.replaceState(null, '', `${location.pathname}${location.search}#${start}`);
  return { name: start, param: null };
}

export function go(route) {
  if (location.hash === '#' + route) render(); else location.hash = route;
}

function renderNav(name) {
  const nav = document.getElementById('nav');
  // Leiste einmal aufbauen und danach nur den aktiven Reiter umschalten – so kann die Glas-Linse weich hinübergleiten.
  if (nav.dataset.built !== '2') {
    const navItems = NAV.map(n => `<a href="#${n.r}" data-r="${n.r}">${icon(n.ic)}<span>${n.label}</span></a>`).join('');
    const sub = SUBNAV.map(n => `<a href="#${n.r}" data-r="${n.r}" class="sub">${icon(n.ic)}<span>${n.label}</span></a>`).join('');
    nav.innerHTML = `<span class="nav-lens" aria-hidden="true"></span><span class="brand">${WORDMARK}</span>${navItems}<div class="sep sub" role="separator"></div>${sub}`;
    nav.dataset.built = '2';
    initNavLens(nav);
  }
  for (const a of nav.querySelectorAll('a[data-r]')) {
    const n = !a.classList.contains('sub') && NAV.find(x => x.r === a.dataset.r);
    if (n ? n.match.includes(name) : a.dataset.r === name) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
  nav.hidden = !hasAccount() || name === 'onboarding' || (!profile() && PUBLIC.has(name) && name !== 'library' && name !== 'ex');
  requestAnimationFrame(() => placeLens(nav));
}

// ---------- Glas-Linse der unteren Leiste (Handy) ----------
// Drücken: die Linse wächst und glänzt. Halten und ziehen: sie folgt dem Finger, der Reiter darunter leuchtet auf.
// Loslassen: sie rastet federnd ein und öffnet den Reiter. Am Computer (Seitenleiste) ist sie aus.
// Bewegt wird sie mit Federn in requestAnimationFrame (nur transform) – keine CSS-Übergänge, die bei jedem
// Fingerzug neu starten und ruckeln.
const DESK = matchMedia('(min-width: 900px)');
const CALM = matchMedia('(prefers-reduced-motion: reduce)');
// [Steifigkeit, Dämpfung]: Position kritisch gedämpft (gleitet einmal zum Ziel, ohne Überschwingen oder Zurückspringen),
// nur das Aufblähen beim Drücken (grow) federt leicht.
const SPRING = { follow: [1400, 75], press: [900, 60], settle: [900, 60], grow: [700, 30] };
const lenses = new WeakMap();
function lensOf(nav) {
  let s = lenses.get(nav);
  const el = nav.querySelector('.nav-lens');
  if (!el) return null;
  if (!s || s.el !== el) { s = { el, x: 0, w: 0, p: 0, vx: 0, vw: 0, vp: 0, tx: 0, tw: 0, tp: 0, mode: 'settle', raf: 0, last: 0, placed: false, held: false, shown: '' }; lenses.set(nav, s); }
  return s;
}
function drawLens(s) {
  const stretch = s.mode === 'follow' ? Math.min(Math.abs(s.vx) / 2600, 0.12) : 0; // schnelles Ziehen zieht die Linse etwas lang
  const sx = 1 + 0.16 * s.p + stretch, sy = 1 + 0.2 * s.p - stretch * 0.4;
  s.el.style.transform = `translate3d(${s.x.toFixed(2)}px,0,0) scale(${sx.toFixed(4)},${sy.toFixed(4)})`;
  const w = `${s.w.toFixed(1)}px`;
  if (w !== s.shown) { s.el.style.width = w; s.shown = w; }
}
function stepLens(s, now) {
  let dt = Math.min(s.last ? (now - s.last) / 1000 : 1 / 60, 1 / 20);
  s.last = now;
  const [k, d] = SPRING[s.mode], [kp, dp] = SPRING.grow;
  for (; dt > 0; dt -= 1 / 240) { // kleine Teilschritte: stabil auch bei hoher Dämpfung
    const h = Math.min(dt, 1 / 240);
    const ex = s.tx - s.x, ew = s.tw - s.w;
    s.vx += (k * ex - d * s.vx) * h; s.x += s.vx * h;
    s.vw += (k * ew - d * s.vw) * h; s.w += s.vw * h;
    if (s.mode !== 'follow') { // nie übers Ziel hinaus (z. B. mit Schwung vom Ziehen): am Ziel anhalten
      if (ex * (s.tx - s.x) < 0) { s.x = s.tx; s.vx = 0; }
      if (ew * (s.tw - s.w) < 0) { s.w = s.tw; s.vw = 0; }
    }
    s.vp += (kp * (s.tp - s.p) - dp * s.vp) * h; s.p += s.vp * h;
  }
  const rest = Math.abs(s.tx - s.x) < 0.15 && Math.abs(s.vx) < 4 && Math.abs(s.tw - s.w) < 0.15 && Math.abs(s.vw) < 4 && Math.abs(s.tp - s.p) < 0.002 && Math.abs(s.vp) < 0.02;
  if (rest && !s.held) { s.x = s.tx; s.w = s.tw; s.p = s.tp; s.vx = s.vw = s.vp = 0; }
  drawLens(s);
  s.raf = rest && !s.held ? 0 : requestAnimationFrame(t => stepLens(s, t));
}
function kickLens(s) {
  if (CALM.matches) { s.x = s.tx; s.w = s.tw; s.p = 0; s.vx = s.vw = s.vp = 0; drawLens(s); return; }
  if (!s.raf) { s.last = 0; s.raf = requestAnimationFrame(t => stepLens(s, t)); }
}
function placeLens(nav, el = nav.querySelector('a[data-r][aria-current=page]:not(.sub)'), { snap = false } = {}) {
  const s = lensOf(nav);
  if (!s) return;
  if (!el || DESK.matches || nav.hidden) { s.el.style.opacity = '0'; s.placed = false; return; }
  if (s.held) return; // solange der Finger auf der Leiste ist, führt er die Linse
  s.tx = el.offsetLeft; s.tw = el.offsetWidth; s.tp = 0; s.mode = 'settle';
  if (snap || !s.placed) { s.x = s.tx; s.w = s.tw; s.p = 0; s.vx = s.vw = s.vp = 0; drawLens(s); s.placed = true; }
  s.el.style.opacity = '1';
  kickLens(s);
}
function initNavLens(nav) {
  const s = lensOf(nav);
  if (!s) return;
  let press = null, swallowClick = false;
  // Maße einmal beim Aufsetzen lesen – beim Ziehen wird nichts mehr gemessen
  const measure = () => [...nav.querySelectorAll('a[data-r]:not(.sub)')].map(a => ({ a, l: a.offsetLeft, w: a.offsetWidth }));
  const follow = clientX => {
    const x = clientX - press.left;
    let best = null;
    for (const it of press.items) { const d = Math.abs(it.l + it.w / 2 - x); if (!best || d < best.d) best = { ...it, d }; }
    if (!best) return;
    if (press.target !== best.a) { press.target = best.a; for (const it of press.items) it.a.classList.toggle('hover', it.a === best.a); tapHaptic(); }
    s.tw = best.w;
    s.tx = press.moved ? Math.min(Math.max(x - best.w / 2, 4), press.width - best.w - 4) : best.l;
    kickLens(s);
  };
  nav.addEventListener('pointerdown', e => {
    if (DESK.matches || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const r = nav.getBoundingClientRect();
    press = { id: e.pointerId, x0: e.clientX, moved: false, target: null, left: r.left, width: r.width, items: measure() };
    if (!s.placed) placeLens(nav, undefined, { snap: true });
    s.held = true; s.mode = 'press'; s.tp = 1; s.el.style.opacity = '1';
    nav.classList.add('pressing');
    follow(e.clientX);
  });
  nav.addEventListener('pointermove', e => {
    if (!press || e.pointerId !== press.id) return;
    if (!press.moved && Math.abs(e.clientX - press.x0) > 8) {
      press.moved = true; s.mode = 'follow'; nav.classList.add('dragging');
      try { nav.setPointerCapture(e.pointerId); } catch { /* */ }
    }
    if (press.moved) follow(e.clientX);
  });
  const end = (e, cancel) => {
    if (!press || e.pointerId !== press.id) return;
    const p = press; press = null;
    s.held = false;
    nav.classList.remove('pressing', 'dragging');
    for (const it of p.items) it.a.classList.remove('hover');
    if (!cancel && p.target) {
      // Tippen wie Ziehen: Markierung sofort auf das Ziel und dort lassen – nicht erst zum alten Reiter zurück
      // und nach dem Laden der Ansicht wieder hin. Der Klick des Links danach wird verschluckt.
      swallowClick = true; setTimeout(() => { swallowClick = false; }, 350);
      for (const a of nav.querySelectorAll('a[data-r]')) if (a === p.target) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
      placeLens(nav, p.target);
      const href = p.target.getAttribute('href');
      if (location.hash !== href) location.hash = href;
    } else placeLens(nav);
  };
  nav.addEventListener('pointerup', e => end(e));
  nav.addEventListener('pointercancel', e => end(e, true));
  nav.addEventListener('click', e => { if (swallowClick) { e.preventDefault(); e.stopPropagation(); } }, true);
  addEventListener('resize', () => placeLens(nav, undefined, { snap: true }));
  DESK.addEventListener?.('change', () => placeLens(nav, undefined, { snap: true }));
}

// ---------- Haptik beim Antippen (nur iOS-App) ----------
// Jedes bedienbare Element gibt beim Loslassen einen leichten Impuls wie die untere Leiste – nicht beim Scrollen
// oder Ziehen (Bewegung > 8 px, Scroll-Geste bricht den Zeiger ab), nicht bei deaktivierten Elementen.
// Die Leiste hat ihre eigene Haptik (Reiterwechsel beim Drücken und Ziehen). Einstellung: Profil › Einstellungen › Training › Vibration.
const TAPPABLE = 'button, a[href], [data-act], [role=button], [role=tab], [role=switch], label.switch, label.btn, summary, select, input[type=checkbox], input[type=radio], .opt, .chip:not(.static), .li:not(.static)';
const TYPING = 'input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]), textarea, [contenteditable]';
const tapHaptic = () => { if (prefs().haptics !== false) haptic(); };
function initTapHaptics() {
  let down = null;
  const opts = { capture: true, passive: true };
  document.addEventListener('pointerdown', e => { down = e.isPrimary ? { id: e.pointerId, x: e.clientX, y: e.clientY } : null; }, opts);
  document.addEventListener('pointercancel', () => { down = null; }, opts);
  document.addEventListener('scroll', () => { down = null; }, opts);
  document.addEventListener('pointerup', e => {
    const d = down; down = null;
    if (!d || d.id !== e.pointerId || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 8) return;
    const el = e.target.closest?.(TAPPABLE);
    if (!el || e.target.closest(TYPING) || el.closest('#nav') || el.matches(':disabled, [aria-disabled=true]') || el.closest('fieldset:disabled')) return;
    tapHaptic();
  }, opts);
}

/** Ansicht zeichnen; dauert es länger als 150 ms, zeigt ein schmaler Balken oben den Fortschritt (loader.js). */
export async function render() {
  const end = document.getElementById('boot') ? () => {} : routeLoading(); // beim Start zeigt #boot den Fortschritt
  try { await renderView(); } finally { end(); }
}
async function renderView() {
  const token = ++renderToken;
  let { name, param } = parseHash();
  // Plan-Code-Link (#planimport/code/MAXPUSH) vor Anmeldung oder Einrichtung merken und danach dort weitermachen
  if (name === 'planimport' && /^code\//i.test(param || '') && (!hasAccount() || !profile())) planCodeMerken(param);
  else if (hasAccount() && profile() && name !== 'planimport') { const p = planCodeHolen(); if (p) { history.replaceState(null, '', `${location.pathname}${location.search}#planimport/${p}`); name = 'planimport'; param = p; } }
  // Konto-Pflicht: ohne Konto geht es nur zur Anmeldung (Hilfe und Impressum bleiben offen)
  if (!hasAccount() && !NO_ACCOUNT.has(name)) { history.replaceState(null, '', `${location.pathname}${location.search}#anmelden`); name = 'anmelden'; param = null; }
  if (cleanup) { try { cleanup(); } catch { /* */ } cleanup = null; }
  const prev = current;
  current = { name, param };
  renderNav(name);
  const main = document.getElementById('main');
  if (!profile() && !PUBLIC.has(name)) {
    // Mit Konto, aber noch ohne Profil: direkt zu den Fragen
    history.replaceState(null, '', `${location.pathname}${location.search}#onboarding`); return renderView();
  }
  try {
    const view = await VIEWS[name]();
    if (token !== renderToken) return;
    // Frischer Container je Ansicht: Listener einer alten Ansicht können nicht weiterfeuern.
    main.innerHTML = '';
    const host = document.createElement('div'); host.className = name !== shownView ? 'view view-in' : 'view'; host.dataset.view = name;
    shownView = name;
    main.appendChild(host);
    const r = await view(host, param);
    if (token !== renderToken) { if (typeof r === 'function') r(); return; }
    cleanup = typeof r === 'function' ? r : null;
  } catch (e) {
    console.error(e);
    logError(e, name);
    main.innerHTML = `<div class="card"><h2>Ansicht konnte nicht geladen werden</h2><p class="small muted" style="margin-top:8px">Fehler: <span data-msg></span></p><div class="row" style="margin-top:14px"><button class="btn primary" data-retry>Erneut versuchen</button>${name === 'onboarding' ? '<button class="btn" data-reset>Einrichtung neu beginnen</button>' : ''}<a class="btn ghost" href="#${startRoute()}">Zum Start</a></div></div>`;
    main.querySelector('[data-msg]').textContent = String(e?.message || e).slice(0, 300);
    main.querySelector('[data-retry]').addEventListener('click', () => render());
    main.querySelector('[data-reset]')?.addEventListener('click', async () => { (await import('./views/onboarding.js')).clearDraft(); render(); });
  }
  updateSessionBar(); updateBuddy(current, { hasRoute });
  if (navigator.userActivation?.hasBeenActive !== false && !main.contains(document.activeElement)) main.focus({ preventScroll: true });
  if (!param || name !== prev?.name) window.scrollTo({ top: 0 }); // gleiche Ansicht, anderer Parameter: Position behalten
}

const PLANCODE_KEY = 'strivon:plancode';
function planCodeMerken(param) { try { localStorage.setItem(PLANCODE_KEY, JSON.stringify({ p: String(param).slice(0, 40), at: Date.now() })); } catch { /* privat */ } }
function planCodeHolen() {
  try {
    const v = JSON.parse(localStorage.getItem(PLANCODE_KEY) || 'null'); localStorage.removeItem(PLANCODE_KEY);
    return v && Date.now() - v.at < 864e5 && /^code\/[A-Za-z0-9-]{4,24}$/.test(v.p) ? v.p : null;
  } catch { return null; }
}

/** Gibt es diese Ansicht? (STRIVON-Coach zeigt nur Tipps/Links zu echten Bereichen) */
export const hasRoute = n => !!VIEWS[n];

/** Letzte Fehler für „Diagnose kopieren“ (Hilfe). Keine Inhalte, nur Meldung und Ansicht. */
export const errorLog = []; // letzte Fehler für Hilfe › Diagnose
function logError(e, where) { errorLog.push({ at: new Date().toISOString(), where, msg: String(e?.message || e).slice(0, 300), stack: String(e?.stack || '').split('\n').slice(0, 4).join(' | ') }); if (errorLog.length > 20) errorLog.shift(); }
addEventListener('error', e => logError(e.error || e.message, 'global'));
addEventListener('unhandledrejection', e => logError(e.reason, 'promise'));

// ---------- Session-Leiste: laufendes Training bleibt überall erreichbar ----------
function updateSessionBar() {
  const bar = document.getElementById('sessionbar');
  const s = activeSession();
  if (!s || current?.name === 'session' || !profile()) { bar.hidden = true; return; }
  const total = s.exercises.reduce((a, e) => a + e.sets.length, 0), done = s.exercises.reduce((a, e) => a + e.sets.filter(x => x.done).length, 0);
  const rest = s.rest && new Date(s.rest.until) > new Date() ? `<span class="pill acc tnum" data-tick="rest">Pause</span>` : '';
  bar.hidden = false;
  bar.innerHTML = `<span class="dot" aria-hidden="true"></span><div class="grow" style="min-width:0"><b style="display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(s.title)}</b>
    <span class="small muted tnum"><span data-tick="dur">${fmtDuration(sessionDurationSec(s), true)}</span> · ${done}/${total} Sätze ${s.status === 'paused' ? '· pausiert' : ''}</span></div>${rest}
    <a class="btn primary small" href="#session">Öffnen</a>`;
}

function tick() {
  const s = activeSession();
  if (s) {
    for (const el of document.querySelectorAll('[data-tick=dur]')) el.textContent = fmtDuration(sessionDurationSec(s.status === 'paused' ? { ...s, ended_at: s.paused_at } : s), true);
    const left = s.rest ? Math.ceil((new Date(s.rest.until) - Date.now()) / 1000) : 0;
    for (const el of document.querySelectorAll('[data-tick=rest]')) el.textContent = left > 0 ? `Pause ${fmtDuration(left, true)}` : 'Pause vorbei';
  }
  document.dispatchEvent(new CustomEvent('athvx:tick'));
}

// ---------- Boot ----------
// Tastatur im Browser (v. a. iOS-Safari): Fenster und Overlays auf den sichtbaren Bereich legen, damit sie direkt über
// der Tastatur sitzen und nichts dazwischen durchscheint. In der App verkleinert iOS die Ansicht selbst (dann ohne Wirkung).
function trackViewport() {
  const vv = window.visualViewport; if (!vv) return;
  const root = document.documentElement;
  let raf = 0;
  const upd = () => {
    raf = 0;
    if (root.classList.contains('kb-open')) return; // App: die Tastaturhöhe kommt von iOS (native.js)
    root.style.setProperty('--vv-top', `${Math.max(0, Math.round(vv.offsetTop))}px`);
    root.style.setProperty('--vv-h', `${Math.round(vv.height)}px`);
    root.classList.toggle('vv-kb', window.innerHeight - vv.height > 120);
  };
  const later = () => { if (!raf) raf = requestAnimationFrame(upd); };
  vv.addEventListener('resize', later); vv.addEventListener('scroll', later); upd();
}

async function boot() {
  trackViewport();
  // Start-Balken (index.html #boot): echte Schritte Module → Katalog → Konto → erste Ansicht; erst bei 100 % weg.
  const bootEl = document.getElementById('boot');
  const bar = bootBar = bootEl ? loadingBar(bootEl, { label: 'STRIVON wird geladen …', creep: false }) : null;
  bar?.set(0.3).creep(0.55, 1200);
  store.loadScope(store.constructor.lastScope ? store.constructor.lastScope() : 'local');
  applyA11y();
  // iOS-App: Statusleiste, Mitteilungen, Apple-Health-Abgleich, Erinnerungen (im Web passiert hier nichts)
  if (isNative()) {
    initNative({ onOpenUrl: h => { location.hash = h; } }).catch(() => {});
    initTapHaptics();
    import('./views/applehealth.js').then(m => m.initNativeHealth()).catch(() => {});
    import('./core/erinnerungen.js').then(m => m.startErinnerungen()).catch(() => {}); // Nahrungsergänzung: lokale Mitteilungen
    import('./core/widgets.js').then(m => m.startWidgets()).catch(() => {}); // Home-Bildschirm-Widgets: Datenstand + Links
    import('./core/siri.js').then(m => m.startSiri()).catch(() => {}); // Siri-Kurzbefehle: Wasser-Warteschlange + Aktionen
  }
  import('./core/dedupe.js').then(m => m.startDedupe(store)).catch(() => {}); // Health-/Strava-Trainings nicht doppelt: an Einheiten hängen, Doppelte zusammenführen
  initPWA(); // früh, damit das Installationsangebot (Android/Chrome) nicht verpasst wird
  import('./offline.js').then(m => m.startOfflineHinweis(store)).catch(() => {}); // „Offline – wird später abgeglichen“
  await loadCatalog();
  bar?.set(0.55).creep(0.7, 800);
  addEventListener('hashchange', render);
  let statusTimer;
  store.on((c) => {
    if (c === 'sessions' || c === '*') updateSessionBar();
    if (c === 'status') { clearTimeout(statusTimer); statusTimer = setTimeout(() => document.dispatchEvent(new CustomEvent('athvx:status')), 50); }
    if (c === '*' || c === 'meta') applyTheme(); // Design-Einstellung kann per Sync von einem anderen Gerät kommen
    if (booted && (c === '*' || (c === 'meta' && !current))) render();
  });
  // Ansichten mit Farben im Markup (SVG-Muskelkarten) neu zeichnen; Live-Training, Coach und Einstellungen behalten ihren Zustand.
  document.addEventListener('strivon:theme', () => { if (booted && current && !['session', 'einstellungen', 'coach'].includes(current.name)) render(); });
  setInterval(tick, 1000);

  let cloudDone; const cloudReady = new Promise(r => { cloudDone = r; });
  onCap(async phase => {
    if (phase !== 'core') { document.dispatchEvent(new CustomEvent('athvx:cap')); return; }
    try { await connectCloud(); } finally { cloudDone(); }
    document.dispatchEvent(new CustomEvent('athvx:cap'));
    // Verbundene Apps (Strava, Polar …) höchstens stündlich im Hintergrund abrufen
    if (hasAccount()) setTimeout(() => import('./views/connections.js').then(m => m.autoSyncConnections()).catch(() => {}), 4000);
    // Mit Konto automatisch in der Community (Profil still anlegen/angleichen; nicht nach „Community verlassen“)
    if (hasAccount()) setTimeout(() => import('./core/communityauto.js').then(m => m.communityAutomatisch()).catch(() => {}), 1200);
    if (booted && current && !NO_ACCOUNT.has(current.name) && !hasAccount()) render();
    document.dispatchEvent(new CustomEvent('strivon:cloud'));
  });
  // Rückkehr von der Anmeldung bei Google/Apple (#konto=angemeldet bzw. #konto=fehler-…)
  let login = null;
  if (/(?:^#|&)konto=/.test(location.hash)) { try { login = (await import('./server.js')).anmeldeErgebnis(); } catch { login = null; } }
  initCapabilities();
  // Angemeldete sollen nie die Startseite sehen: ohne lokalen Stand kurz auf Konto & Sync warten.
  bar?.set(0.6, login?.ok ? 'Deine Daten werden geladen …' : 'Dein Konto wird geladen …').creep(0.8, 5000);
  await Promise.race([cloudReady, new Promise(r => setTimeout(r, login?.ok ? 15000 : 7000))]);
  const setHash = h => history.replaceState(null, '', `${location.pathname}${location.search}#${h}`);
  if (login?.ok) { setHash(profile() ? 'today' : 'onboarding'); setTimeout(() => toast(cap.server?.user?.email ? `Angemeldet als ${cap.server.user.email}` : 'Angemeldet.', { type: 'ok' }), 400); }
  else if (login) { (await import('./views/account.js')).setLoginError(login.code); setHash('anmelden'); }
  // Tipp auf die tägliche Coach-Nachricht (sw.js): passende Ansicht öffnen
  navigator.serviceWorker?.addEventListener('message', e => {
    if (e.data?.type !== 'strivon:push-oeffnen') return;
    try { const u = new URL(e.data.url || '', location.href); location.hash = u.hash ? u.hash.slice(1) : 'coach'; } catch { location.hash = 'coach'; }
  });
  bar?.set(0.8).creep(0.9, 900);
  booted = true;
  import('./core/chatapi.js').then(m => { // Punkt am Freunde-Reiter + Zahl am App-Symbol bei ungelesenen Chats
    m.initChatBadge();
    const badge = () => import('./native.js').then(N => N.appBadge(m.ungelesen())).catch(() => {});
    m.onUngelesen(badge);
    // Eine Mitteilung kann eine ältere Zahl gesetzt haben: nach dem Abgleich beim Start/Zurückkehren neu setzen
    setTimeout(badge, 5000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) setTimeout(badge, 5000); });
  }).catch(() => {});
  // Abdeckung aus <main> lösen: render() leert <main>, der Balken bleibt stehen, bis die erste Ansicht fertig ist.
  if (bootEl) document.body.appendChild(bootEl);
  await render();
  await bar?.done({ keep: true });
  if (bootEl) { bootEl.classList.add('boot-out'); setTimeout(() => bootEl.remove(), reducedMotion() ? 0 : 180); }
  hideSplash();
  addEventListener('pagehide', () => store.persistNow());
  addEventListener('visibilitychange', () => { if (document.hidden) store.persistNow(); });
}

let booted = false;
async function connectCloud() {
    if (cap.db && cap.uid) {
      const wasLocal = store.scope !== cap.uid;
      await store.connect(cap.db, cap.uid);
      if (wasLocal && booted) render();
      const accountEmpty = COLLS.every(c => c === 'consents' || !Object.keys(store.data[c] || {}).length);
      if (store.pendingMerge && accountEmpty) {
        store.mergeLocal(); store.discardLocal();
        toast('Deine bisherigen Daten sind jetzt in deinem Konto gespeichert.', { type: 'ok', ms: 5000 });
        if (booted) render();
      } else if (store.pendingMerge) {
        const ok = await confirmDialog('Auf diesem Gerät gibt es Daten aus dem lokalen Modus. Sollen sie in dein Konto übernommen werden? Bestehende Kontodaten bleiben erhalten; bei Konflikten gewinnt der neuere Stand.', { ok: 'Übernehmen', title: 'Lokale Daten übernehmen?' });
        if (ok) { store.mergeLocal(); store.discardLocal(); toast('Lokale Daten übernommen.', { type: 'ok' }); } else store.pendingMerge = false;
        if (booted) render();
      }
    } else if (store.scope !== 'local' && !cap.db) {
      // Keine Cloud verfügbar → zuletzt bekannter Cache bleibt lesbar, Schreibvorgänge landen in der Outbox
      store.status.mode = 'offline-cache'; store.emit('status');
    }
}

let bootBar = null;
// Start fehlgeschlagen: Balken bleibt ehrlich stehen (rot) mit Meldung statt endlos „wird geladen“.
boot().catch(e => {
  console.error(e); logError(e, 'boot'); hideSplash();
  bootBar?.fail('STRIVON konnte nicht gestartet werden. Prüfe die Verbindung und lade die Seite neu.', { retry: () => location.reload(), retryLabel: 'Neu laden' });
});

export { app, vname, prefs };
