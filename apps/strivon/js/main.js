// Einstieg: Boot, Navigation (Kap. 3), Hash-Router, Session-Leiste, Sync-Status.

import { store } from './store.js';
import { cap, initCapabilities, onCap } from './platform.js';
import { app, loadCatalog, profile, activeSession, prefs, applyA11y, applyTheme, vname, mod } from './app.js';
import { icon, esc, WORDMARK, toast, confirmDialog } from './ui.js';
import { fmtDuration } from './core/units.js';
import { sessionDurationSec } from './core/stats.js';
import { initPWA } from './pwa.js';
import { loadingBar, routeLoading, reducedMotion } from './loader.js';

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
  essensplan: () => import('./views/nutri-ai.js').then(m => m.mealPlanView)
};
// Routen ohne Konto-Profil erreichbar (öffentliche Inhalte)
const PUBLIC = new Set(['welcome', 'onboarding', 'anmelden', 'konto', 'library', 'ex', 'help', 'install']);
const NAV = [
  { r: 'today', label: 'Heute', ic: 'home', match: ['today', 'calendar'] },
  { r: 'training', label: 'Training', ic: 'dumbbell', match: ['training', 'history', 'hist', 'analysis', 'library', 'ex', 'session', 'replay', 'timer', 'orte', 'ziele', 'cooldown', 'skills', 'skill', 'planimport', 'laufziel'] },
  { r: '+', label: 'Schnell', ic: 'plus' },
  { r: 'nutrition', label: 'Ernährung', ic: 'food', match: ['nutrition', 'recipes', 'essensplan'] },
  { r: 'community', label: 'Community', ic: 'users', match: ['community'] },
  { r: 'profile', label: 'Profil', ic: 'user', match: ['profile', 'einstellungen', 'integrations', 'privacy', 'progress', 'help', 'install', 'monat', 'zusammenhaenge', 'zyklus'] }
];
const SUBNAV = [
  { r: 'endurance', label: 'Ausdauer', ic: 'run' }, { r: 'health', label: 'Gesundheit', ic: 'heart' },
  { r: 'coach', label: 'Coach', ic: 'chat' }, { r: 'calendar', label: 'Kalender', ic: 'calendar' }, { r: 'library', label: 'Übungen', ic: 'cube' }
];

let cleanup = null, current = null, renderToken = 0;

export function parseHash() {
  const h = decodeURIComponent(location.hash.slice(1));
  if (!h) return { name: profile() ? 'today' : 'welcome', param: null };
  const i = h.indexOf('-');
  const name = i > 0 && VIEWS[h.slice(0, i)] && !VIEWS[h] ? h.slice(0, i) : h;
  const param = name === h ? null : h.slice(name.length + 1);
  return VIEWS[name] ? { name, param } : { name: 'today', param: null };
}

export function go(route) {
  if (location.hash === '#' + route) render(); else location.hash = route;
}

function renderNav(name) {
  const nav = document.getElementById('nav');
  const navItems = NAV.map(n => {
    if (n.r === '+') return `<a href="#" class="quick" data-quick aria-label="Schnellmenü öffnen"><span class="qb">${icon('plus')}</span><span class="sub-l" hidden>Schnellmenü</span></a>`;
    const cur = n.match.includes(name) ? 'aria-current="page"' : '';
    return `<a href="#${n.r}" ${cur}>${icon(n.ic)}<span>${n.label}</span></a>`;
  }).join('');
  const sub = SUBNAV.map(n => `<a href="#${n.r}" class="sub" ${n.r === name ? 'aria-current="page"' : ''}>${icon(n.ic)}<span>${n.label}</span></a>`).join('');
  nav.innerHTML = `<a class="brand" href="#today" aria-label="STRIVON Startseite">${WORDMARK}</a>${navItems}<div class="sep sub" role="separator"></div>${sub}`;
  nav.hidden = !profile() && PUBLIC.has(name) && name !== 'library' && name !== 'ex';
}

/** Ansicht zeichnen; dauert es länger als 150 ms, zeigt ein schmaler Balken oben den Fortschritt (loader.js). */
export async function render() {
  const end = document.getElementById('boot') ? () => {} : routeLoading(); // beim Start zeigt #boot den Fortschritt
  try { await renderView(); } finally { end(); }
}
async function renderView() {
  const token = ++renderToken;
  const { name, param } = parseHash();
  if (cleanup) { try { cleanup(); } catch { /* */ } cleanup = null; }
  current = { name, param };
  renderNav(name);
  const main = document.getElementById('main');
  if (!profile() && !PUBLIC.has(name)) { renderGate(main, name); updateSessionBar(); updateFab(); return; }
  try {
    const view = await VIEWS[name]();
    if (token !== renderToken) return;
    // Frischer Container je Ansicht: Listener einer alten Ansicht können nicht weiterfeuern.
    main.innerHTML = '';
    const host = document.createElement('div'); host.className = 'view'; host.dataset.view = name;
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
  updateSessionBar(); updateFab();
  if (navigator.userActivation?.hasBeenActive !== false && !main.contains(document.activeElement)) main.focus({ preventScroll: true });
  if (!param || name !== current?.name) window.scrollTo({ top: 0 });
}

export function currentRoute() { return current; }

/** Schwebender Coach-Knopf: Chat auf jeder Seite, ohne die Ansicht zu verlassen. */
const NO_FAB = new Set(['coach', 'session', 'onboarding', 'welcome', 'replay']);
function updateFab() {
  let fab = document.getElementById('coachfab');
  const show = !!profile() && mod('coach') && !NO_FAB.has(current?.name);
  if (!show) { if (fab) fab.hidden = true; return; }
  if (!fab) {
    fab = document.createElement('button');
    fab.id = 'coachfab'; fab.className = 'fab'; fab.type = 'button';
    fab.setAttribute('aria-label', 'Coach-Chat öffnen');
    fab.innerHTML = `${icon('chat')}<span>Coach</span>`;
    fab.addEventListener('click', openCoachChat);
    document.body.appendChild(fab);
  }
  fab.hidden = false;
}
async function openCoachChat() {
  const [{ openSheet }, { coach }] = await Promise.all([import('./ui.js'), import('./views/coach.js')]);
  let off = null;
  const sh = openSheet('<div class="coach-sheet"></div>', { title: 'Coach', onClose: () => { try { off?.(); } catch { /* */ } } });
  off = coach(sh.el.querySelector('.coach-sheet'), null, { compact: true });
  setTimeout(() => sh.el.querySelector('#ci')?.focus(), 60);
}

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

// ---------- Schnellmenü ----------
async function quickMenu() {
  const { openSheet } = await import('./ui.js');
  const items = [
    ['session-start', 'dumbbell', 'Training starten', 'Plan, freie Session oder Vorlage'],
    ['food', 'food', 'Mahlzeit erfassen', 'Kamera (Barcode, Essen, Nährwerttabelle), Suche oder Text'],
    ['coach', 'chat', 'Coach fragen', 'Plan erstellen oder anpassen, Fragen klären'],
    ['calendar', 'calendar', 'Kalender', 'Woche planen und verschieben'],
    ['library', 'cube', 'Übungsbibliothek', '3D-Anleitungen und Varianten']
  ];
  const s = openSheet(`<div class="list">${items.map(([k, ic, t, d]) => `<button class="li" data-q="${k}"><span class="thumb">${icon(ic)}</span><span class="grow"><span class="ttl">${t}</span><br><span class="sub">${d}</span></span>${icon('right')}</button>`).join('')}</div>`, { title: 'Schnellmenü' });
  s.el.onclick = e => {
    const b = e.target.closest('[data-q]'); if (!b) return;
    s.close();
    const q = b.dataset.q;
    if (q === 'session-start') import('./views/session.js').then(m => m.startSheet());
    else if (q === 'food') go('nutrition-add');
    else go(q);
  };
}

// ---------- Boot ----------
async function boot() {
  // Start-Balken (index.html #boot): echte Schritte Module → Katalog → Konto → erste Ansicht; erst bei 100 % weg.
  const bootEl = document.getElementById('boot');
  const bar = bootBar = bootEl ? loadingBar(bootEl, { label: 'STRIVON wird geladen …', creep: false }) : null;
  bar?.set(0.3).creep(0.55, 1200);
  store.loadScope(store.constructor.lastScope ? store.constructor.lastScope() : 'local');
  applyA11y();
  initPWA(); // früh, damit das Installationsangebot (Android/Chrome) nicht verpasst wird
  await loadCatalog();
  bar?.set(0.55).creep(0.7, 800);
  addEventListener('hashchange', render);
  document.addEventListener('click', e => {
    if (e.target.closest('[data-quick]')) { e.preventDefault(); quickMenu(); }
  });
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
    document.dispatchEvent(new CustomEvent('strivon:cloud'));
  });
  // Rückkehr von der Anmeldung bei Google/Apple (#konto=angemeldet bzw. #konto=fehler-…)
  let login = null;
  if (/(?:^#|&)konto=/.test(location.hash)) { try { login = (await import('./server.js')).anmeldeErgebnis(); } catch { login = null; } }
  initCapabilities();
  // Angemeldete sollen nie die Startseite sehen: ohne lokalen Stand kurz auf Konto & Sync warten.
  if (!profile() || login?.ok) {
    bar?.set(0.6, login?.ok ? 'Deine Daten werden geladen …' : 'Dein Konto wird geladen …').creep(0.8, 5000);
    await Promise.race([cloudReady, new Promise(r => setTimeout(r, login?.ok ? 15000 : 7000))]);
  }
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
  // Abdeckung aus <main> lösen: render() leert <main>, der Balken bleibt stehen, bis die erste Ansicht fertig ist.
  if (bootEl) document.body.appendChild(bootEl);
  await render();
  await bar?.done({ keep: true });
  if (bootEl) { bootEl.classList.add('boot-out'); setTimeout(() => bootEl.remove(), reducedMotion() ? 0 : 180); }
  addEventListener('pagehide', () => store.persistNow());
  addEventListener('visibilitychange', () => { if (document.hidden) store.persistNow(); });
}

let booted = false;
async function connectCloud() {
    if (cap.db && cap.uid) {
      const wasLocal = store.scope !== cap.uid;
      await store.connect(cap.db, cap.uid);
      if (wasLocal && booted) render();
      if (store.pendingMerge) {
        const ok = await confirmDialog('Auf diesem Gerät gibt es Daten aus dem lokalen Modus. Sollen sie in dein Konto übernommen werden? Bestehende Kontodaten bleiben erhalten; bei Konflikten gewinnt der neuere Stand.', { ok: 'Übernehmen', title: 'Lokale Daten übernehmen?' });
        if (ok) { store.mergeLocal(); toast('Lokale Daten übernommen.', { type: 'ok' }); } else store.pendingMerge = false;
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
  console.error(e); logError(e, 'boot');
  bootBar?.fail('STRIVON konnte nicht gestartet werden. Prüfe die Verbindung und lade die Seite neu.', { retry: () => location.reload(), retryLabel: 'Neu laden' });
});

export { app, vname, prefs };
