// Einstieg: Boot, Navigation (Kap. 3), Hash-Router, Session-Leiste, Sync-Status.

import { store, COLLS } from './store.js';
import { cap, initCapabilities, onCap, premium } from './platform.js';
import { app, loadCatalog, profile, activeSession, prefs, applyA11y, applyTheme, vname } from './app.js';
import { icon, esc, WORDMARK, toast, confirmDialog } from './ui.js';
import { fmtDuration } from './core/units.js';
import { sessionDurationSec } from './core/stats.js';
import { initPWA } from './pwa.js';
import { isNative, initNative, hideSplash, haptic } from './native.js';
import { loadingBar, routeLoading, reducedMotion } from './loader.js';
import { hasAccount, pendingConsent, recordAccountConsent } from './views/account.js';
import { updateBuddy } from './coachbuddy.js';

const VIEWS = {
  welcome: () => import('./views/welcome.js').then(m => m.welcome),
  onboarding: () => import('./views/welcome.js').then(m => m.onboarding),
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
  nutrition: () => import('./views/nutrition.js').then(m => m.nutrition),
  recipes: () => import('./views/nutrition.js').then(m => m.recipesView),
  endurance: () => import('./views/endurance.js').then(m => m.endurance),
  act: () => import('./views/endurance.js').then(m => m.activityDetail),
  health: () => import('./views/health.js').then(m => m.health),
  coach: () => import('./views/coach.js').then(m => m.coach),
  community: () => import('./views/community.js').then(m => m.community),
  profile: () => import('./views/profile.js').then(m => m.profileView),
  einstellungen: () => import('./views/profile.js').then(m => m.settings),
  integrations: () => import('./views/profile.js').then(m => m.integrations),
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
  technik: () => import('./views/coachx.js').then(m => m.techView),
  essensplan: () => import('./views/nutri-ai.js').then(m => m.mealPlanView),
  // Training nach Sportart, eigene Workouts & Übungen (views/sport.js)
  sport: () => import('./views/sport.js').then(m => m.sportView),
  workout: () => import('./views/sport.js').then(m => m.workoutEditor),
  // Live-Aufzeichnung & Datei-Import (views/gpsrec.js, views/imports.js)
  aufzeichnen: () => import('./views/gpsrec.js').then(m => m.recordView),
  datenimport: () => import('./views/imports.js').then(m => m.dataImportView),
  // Verbundene Apps (views/connections.js)
  verbindungen: () => import('./views/connections.js').then(m => m.connectionsView),
  applehealth: () => import('./views/applehealth.js').then(m => m.appleHealthView),
  // STRIVON Premium: Preise, Code aktivieren, Abo verwalten (views/premium.js)
  premium: () => import('./views/premium.js').then(m => m.premiumView)
};
// Routen ohne Konto-Profil erreichbar (öffentliche Inhalte)
const PUBLIC = new Set(['welcome', 'onboarding', 'anmelden', 'konto', 'library', 'ex', 'help', 'install']);
// Ohne Konto nur: Startseite, Konto erstellen/Anmelden, Hilfe (Impressum/Datenschutz), Installationsanleitung
const NO_ACCOUNT = new Set(['welcome', 'anmelden', 'help', 'install']);
// STRIVON Premium: ohne Premium zeigen diese Bereiche die Sperrseite (views/premium.js); Training bleibt frei
const PREMIUM_ROUTES = new Set(['nutrition', 'recipes', 'essensplan', 'community']);
const PREMIUM_NAV = new Set(['nutrition', 'community']);
// Untere Leiste: fünf Reiter, „Essen“ in der Mitte. Kein Plus-Knopf – Essen erfassen läuft über den Essen-Reiter.
const NAV = [
  { r: 'today', label: 'Start', ic: 'home', match: ['today', 'calendar', 'profile', 'einstellungen', 'integrations', 'privacy', 'progress', 'help', 'install', 'monat', 'zusammenhaenge', 'zyklus', 'verbindungen', 'datenimport', 'applehealth', 'konto', 'health', 'coach', 'wochenfazit', 'premium'] },
  { r: 'training', label: 'Training', ic: 'dumbbell', match: ['training', 'analysis', 'library', 'ex', 'session', 'replay', 'timer', 'orte', 'ziele', 'cooldown', 'skills', 'skill', 'planimport', 'laufziel', 'sport', 'workout', 'aufzeichnen', 'endurance', 'technik'] },
  { r: 'nutrition', label: 'Essen', ic: 'cutlery', match: ['nutrition', 'recipes', 'essensplan'] },
  { r: 'history', label: 'Verlauf', ic: 'clock', match: ['history', 'hist', 'act'] },
  { r: 'community', label: 'Freunde', ic: 'users', match: ['community'] }
];
const SUBNAV = [
  { r: 'endurance', label: 'Ausdauer', ic: 'run' }, { r: 'health', label: 'Gesundheit', ic: 'heart' },
  { r: 'coach', label: 'Coach', ic: 'chat' }, { r: 'calendar', label: 'Kalender', ic: 'calendar' }, { r: 'library', label: 'Übungen', ic: 'cube' },
  { r: 'profile', label: 'Profil', ic: 'user' }
];

let cleanup = null, current = null, renderToken = 0;

export function parseHash() {
  const h = decodeURIComponent(location.hash.slice(1));
  if (!h) return { name: !hasAccount() ? 'welcome' : profile() ? 'today' : 'onboarding', param: null };
  const i = h.search(/[-/]/); // #ansicht-param und #ansicht/param
  const name = i > 0 && VIEWS[h.slice(0, i)] && !VIEWS[h] ? h.slice(0, i) : h;
  const param = name === h ? null : h.slice(name.length + 1);
  return VIEWS[name] ? { name, param } : { name: 'today', param: null };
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
    nav.innerHTML = `<span class="nav-lens" aria-hidden="true"></span><a class="brand" href="#today" aria-label="STRIVON Startseite">${WORDMARK}</a>${navItems}<div class="sep sub" role="separator"></div>${sub}`;
    nav.dataset.built = '2';
    initNavLens(nav);
  }
  // Kleines Schloss an Essen und Freunde, solange Premium fehlt (die Reiter bleiben sichtbar)
  const locked = !premium();
  for (const a of nav.querySelectorAll('a[data-r]')) {
    if (!PREMIUM_NAV.has(a.dataset.r)) continue;
    let b = a.querySelector('.nav-lock');
    if (locked && !b) { b = document.createElement('span'); b.className = 'nav-lock'; b.innerHTML = icon('lock'); a.appendChild(b); }
    if (!locked && b) b.remove();
    a.classList.toggle('locked', locked);
    if (locked) a.setAttribute('aria-label', `${a.textContent.trim()} – mit Premium`); else a.removeAttribute('aria-label');
  }
  for (const a of nav.querySelectorAll('a[data-r]')) {
    const n = !a.classList.contains('sub') && NAV.find(x => x.r === a.dataset.r);
    if (n ? n.match.includes(name) : a.dataset.r === name) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
  nav.hidden = !hasAccount() || (!profile() && PUBLIC.has(name) && name !== 'library' && name !== 'ex');
  requestAnimationFrame(() => placeLens(nav));
}

// ---------- Glas-Linse der unteren Leiste (Handy) ----------
// Drücken: die Linse wächst und glänzt. Halten und ziehen: sie folgt dem Finger, der Reiter darunter leuchtet auf.
// Loslassen: sie rastet ein und öffnet den Reiter. Am Computer (Seitenleiste) ist sie aus.
const DESK = matchMedia('(min-width: 900px)');
function placeLens(nav, el = nav.querySelector('a[data-r][aria-current=page]:not(.sub)')) {
  const lens = nav.querySelector('.nav-lens');
  if (!lens) return;
  if (!el || DESK.matches || nav.hidden) { lens.style.opacity = '0'; return; }
  const first = !lens.dataset.placed;
  if (first) lens.classList.add('instant');
  lens.style.setProperty('--lens-x', `${el.offsetLeft}px`);
  lens.style.setProperty('--lens-w', `${el.offsetWidth}px`);
  lens.style.opacity = '1';
  lens.dataset.placed = '1';
  if (first) requestAnimationFrame(() => requestAnimationFrame(() => lens.classList.remove('instant')));
}
function initNavLens(nav) {
  const lens = nav.querySelector('.nav-lens');
  let press = null, swallowClick = false;
  const items = () => [...nav.querySelectorAll('a[data-r]:not(.sub)')];
  const follow = x => {
    const rect = nav.getBoundingClientRect();
    let best = null;
    for (const a of items()) { const r = a.getBoundingClientRect(); const d = Math.abs(r.left + r.width / 2 - x); if (!best || d < best.d) best = { a, d, w: r.width }; }
    if (!best) return;
    if (press.target !== best.a) { press.target = best.a; for (const a of items()) a.classList.toggle('hover', a === best.a); haptic(); }
    const left = press.moved ? Math.min(Math.max(x - rect.left - best.w / 2, 4), rect.width - best.w - 4) : best.a.offsetLeft;
    lens.style.setProperty('--lens-x', `${left}px`);
    lens.style.setProperty('--lens-w', `${best.w}px`);
    lens.style.opacity = '1';
  };
  nav.addEventListener('pointerdown', e => {
    if (DESK.matches || (e.pointerType === 'mouse' && e.button !== 0)) return;
    press = { id: e.pointerId, x0: e.clientX, moved: false, target: null };
    nav.classList.add('pressing');
    follow(e.clientX);
  });
  nav.addEventListener('pointermove', e => {
    if (!press || e.pointerId !== press.id) return;
    if (!press.moved && Math.abs(e.clientX - press.x0) > 8) {
      press.moved = true; nav.classList.add('dragging');
      try { nav.setPointerCapture(e.pointerId); } catch { /* */ }
    }
    if (press.moved) follow(e.clientX);
  });
  const end = (e, cancel) => {
    if (!press || e.pointerId !== press.id) return;
    const p = press; press = null;
    nav.classList.remove('pressing', 'dragging');
    for (const a of items()) a.classList.remove('hover');
    if (p.moved && !cancel && p.target) {
      swallowClick = true; setTimeout(() => { swallowClick = false; }, 350);
      const href = p.target.getAttribute('href');
      if (location.hash !== href) location.hash = href; else placeLens(nav);
    } else placeLens(nav);
  };
  nav.addEventListener('pointerup', e => end(e));
  nav.addEventListener('pointercancel', e => end(e, true));
  nav.addEventListener('click', e => { if (swallowClick) { e.preventDefault(); e.stopPropagation(); } }, true);
  addEventListener('resize', () => placeLens(nav));
  DESK.addEventListener?.('change', () => placeLens(nav));
}

/** Ansicht zeichnen; dauert es länger als 150 ms, zeigt ein schmaler Balken oben den Fortschritt (loader.js). */
export async function render() {
  const end = document.getElementById('boot') ? () => {} : routeLoading(); // beim Start zeigt #boot den Fortschritt
  try { await renderView(); } finally { end(); }
}
async function renderView() {
  const token = ++renderToken;
  let { name, param } = parseHash();
  // Konto-Pflicht: ohne Konto geht es nur zur Konto-Seite (Startseite, Hilfe und Impressum bleiben offen)
  if (!hasAccount() && !NO_ACCOUNT.has(name)) { history.replaceState(null, '', `${location.pathname}${location.search}#anmelden`); name = 'anmelden'; param = null; }
  if (cleanup) { try { cleanup(); } catch { /* */ } cleanup = null; }
  current = { name, param };
  renderNav(name);
  const main = document.getElementById('main');
  if (!profile() && !PUBLIC.has(name)) {
    // Mit Konto, aber noch ohne Profil: direkt zu den Fragen (Bereichsname bleibt für den Hinweis erhalten)
    if (hasAccount()) { history.replaceState(null, '', `${location.pathname}${location.search}#onboarding`); return renderView(); }
    renderGate(main, name); updateSessionBar(); updateBuddy(current, { hasRoute }); return;
  }
  try {
    const locked = PREMIUM_ROUTES.has(name) && !premium();
    const view = locked ? (await import('./views/premium.js')).paywallFor(name) : await VIEWS[name]();
    if (token !== renderToken) return;
    // Frischer Container je Ansicht: Listener einer alten Ansicht können nicht weiterfeuern.
    main.innerHTML = '';
    const host = document.createElement('div'); host.className = 'view'; host.dataset.view = locked ? 'paywall' : name;
    main.appendChild(host);
    const r = await view(host, param);
    if (token !== renderToken) { if (typeof r === 'function') r(); return; }
    cleanup = typeof r === 'function' ? r : null;
  } catch (e) {
    console.error(e);
    logError(e, name);
    main.innerHTML = `<div class="card"><h2>Ansicht konnte nicht geladen werden</h2><p class="small muted" style="margin-top:8px">Fehler: <span data-msg></span></p><div class="row" style="margin-top:14px"><button class="btn primary" data-retry>Erneut versuchen</button>${name === 'onboarding' ? '<button class="btn" data-reset>Einrichtung neu beginnen</button>' : ''}<a class="btn ghost" href="#${profile() ? 'today' : 'welcome'}">Zur Startseite</a></div></div>`;
    main.querySelector('[data-msg]').textContent = String(e?.message || e).slice(0, 300);
    main.querySelector('[data-retry]').addEventListener('click', () => render());
    main.querySelector('[data-reset]')?.addEventListener('click', async () => { (await import('./views/welcome.js')).clearDraft(); render(); });
  }
  updateSessionBar(); updateBuddy(current, { hasRoute });
  if (navigator.userActivation?.hasBeenActive !== false && !main.contains(document.activeElement)) main.focus({ preventScroll: true });
  if (!param || name !== current?.name) window.scrollTo({ top: 0 });
}

export function currentRoute() { return current; }

/** Gibt es diese Ansicht? (STRIVON-Coach zeigt nur Tipps/Links zu echten Bereichen) */
export const hasRoute = n => !!VIEWS[n];

/** Bereiche, die ein Profil brauchen: erklären statt still auf die Startseite zu springen. */
const GATE_NAMES = { today: 'Heute', calendar: 'Kalender', training: 'Training', history: 'Verlauf', analysis: 'Analyse', nutrition: 'Ernährung', recipes: 'Rezepte', endurance: 'Ausdauer', health: 'Gesundheit', coach: 'Coach', community: 'Community', profile: 'Profil', progress: 'Fortschritt' };
function renderGate(main, name) {
  main.innerHTML = `<div class="view"><div class="empty" style="padding:48px 16px">${icon('user')}<h2 style="margin-top:6px">${esc(GATE_NAMES[name] || 'Dieser Bereich')} braucht dein Profil</h2>
    <p class="muted" style="max-width:420px;margin:8px auto 0">In 2 Minuten erstellst du kostenlos dein Profil und deinen ersten Trainingsplan. Die Übungsbibliothek kannst du auch ohne Profil ansehen.</p>
    <div class="row" style="justify-content:center;margin-top:16px"><a class="btn primary" href="#onboarding">Kostenlos starten</a><a class="btn" href="#library">Übungen ansehen</a></div></div></div>`;
}

/** Letzte Fehler für „Diagnose kopieren“ (Hilfe). Keine Inhalte, nur Meldung und Ansicht. */
export const errorLog = [];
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
async function boot() {
  // Start-Balken (index.html #boot): echte Schritte Module → Katalog → Konto → erste Ansicht; erst bei 100 % weg.
  const bootEl = document.getElementById('boot');
  const bar = bootBar = bootEl ? loadingBar(bootEl, { label: 'STRIVON wird geladen …', creep: false }) : null;
  bar?.set(0.3).creep(0.55, 1200);
  store.loadScope(store.constructor.lastScope ? store.constructor.lastScope() : 'local');
  applyA11y();
  // iOS-App: Statusleiste, Mitteilungen, Kauf-Updates, Apple-Health-Abgleich (im Web passiert hier nichts)
  if (isNative()) {
    initNative({ onOpenUrl: h => { location.hash = h; } }).catch(() => {});
    import('./views/premium.js').then(m => m.initNativePremium()).catch(() => {});
    import('./views/applehealth.js').then(m => m.initNativeHealth()).catch(() => {});
  }
  initPWA(); // früh, damit das Installationsangebot (Android/Chrome) nicht verpasst wird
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
  // Premium freigeschaltet bzw. abgelaufen: Schlösser und gesperrte Bereiche sofort aktualisieren
  document.addEventListener('strivon:premium', () => {
    lastPremium = premium();
    if (lastPremium) store.releaseHold();
    if (booted && current && (PREMIUM_ROUTES.has(current.name) || ['today', 'profile'].includes(current.name))) render();
    else if (current) renderNav(current.name);
  });
  let lastPremium = premium(); // Konto/Status später geladen (z. B. langsames Netz): Stand angleichen
  document.addEventListener('athvx:cap', () => { if (premium() !== lastPremium) { lastPremium = premium(); document.dispatchEvent(new CustomEvent('strivon:premium')); } });
  document.addEventListener('strivon:theme', () => { if (booted && current && !['session', 'einstellungen', 'coach'].includes(current.name)) render(); });
  setInterval(tick, 1000);

  let cloudDone; const cloudReady = new Promise(r => { cloudDone = r; });
  onCap(async phase => {
    if (phase !== 'core') { document.dispatchEvent(new CustomEvent('athvx:cap')); return; }
    try { await connectCloud(); } finally { cloudDone(); }
    document.dispatchEvent(new CustomEvent('athvx:cap'));
    // Verbundene Apps (Strava, Polar …) höchstens stündlich im Hintergrund abrufen
    if (hasAccount()) setTimeout(() => import('./views/connections.js').then(m => m.autoSyncConnections()).catch(() => {}), 4000);
    if (booted && current && !NO_ACCOUNT.has(current.name) && !hasAccount()) render();
    document.dispatchEvent(new CustomEvent('strivon:cloud'));
  });
  // Rückkehr von der Anmeldung bei Google/Apple (#konto=angemeldet bzw. #konto=fehler-…)
  let login = null;
  const kauf = /(?:^#|&)premium=(ok|abbruch)\b/.exec(location.hash)?.[1] || null;
  if (/(?:^#|&)konto=/.test(location.hash)) { try { login = (await import('./server.js')).anmeldeErgebnis(); } catch { login = null; } }
  initCapabilities();
  // Angemeldete sollen nie die Startseite sehen: ohne lokalen Stand kurz auf Konto & Sync warten.
  bar?.set(0.6, login?.ok ? 'Deine Daten werden geladen …' : 'Dein Konto wird geladen …').creep(0.8, 5000);
  await Promise.race([cloudReady, new Promise(r => setTimeout(r, login?.ok ? 15000 : 7000))]);
  if (login?.ok && pendingConsent()) recordAccountConsent();
  const setHash = h => history.replaceState(null, '', `${location.pathname}${location.search}#${h}`);
  if (login?.ok) { setHash(profile() ? 'today' : 'onboarding'); setTimeout(() => toast(cap.server?.user?.email ? `Angemeldet als ${cap.server.user.email}` : 'Angemeldet.', { type: 'ok' }), 400); }
  else if (login) { (await import('./views/account.js')).setLoginError(login.code); setHash('anmelden'); }
  // Rückkehr von der Bezahlseite (#premium=ok bzw. #premium=abbruch): Stand neu laden, ehrlich melden
  if (kauf) {
    setHash('premium');
    if (kauf === 'abbruch') setTimeout(() => toast('Kauf abgebrochen – es wurde nichts abgebucht.'), 400);
    else {
      setTimeout(() => toast('Danke! Premium wird freigeschaltet, sobald die Zahlung bestätigt ist.', { type: 'ok', ms: 6000 }), 400);
      (async () => {
        const { syncAbo } = await import('./views/premium.js');
        for (let i = 0; i < 6 && !premium(); i++) { await new Promise(r => setTimeout(r, 3000)); try { await syncAbo(); } catch { /* nächster Versuch */ } }
        document.dispatchEvent(new CustomEvent('strivon:premium'));
      })();
    }
  }
  if (premium()) store.releaseHold();
  // Tipp auf die tägliche Coach-Nachricht (sw.js): passende Ansicht öffnen
  navigator.serviceWorker?.addEventListener('message', e => {
    if (e.data?.type !== 'strivon:push-oeffnen') return;
    try { const u = new URL(e.data.url || '', location.href); location.hash = u.hash ? u.hash.slice(1) : 'coach'; } catch { location.hash = 'coach'; }
  });
  bar?.set(0.8).creep(0.9, 900);
  booted = true;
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
