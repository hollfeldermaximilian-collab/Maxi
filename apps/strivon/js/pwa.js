// Web-App auf dem Handy (nur eigene Webseite, gebaut mit tools/build-web.sh):
// Service Worker für den Start ohne Internet, neue Versionen von selbst übernehmen, Installationshilfe.
// In Claude (Artifact) passiert hier nichts – dort gibt es weder sw.js noch die Kennung im HTML.
import { standalone } from './platform.js';
import { isNative } from './native.js';
import { store } from './store.js';
import { isDictating } from './dictation.js';
import { activeSession } from './app.js';
import { icon, toast } from './ui.js';

/** true nur in der Web-Version (build-web.sh setzt <meta name="strivon:build" content="web">).
 *  In der iOS-App (gleicher Build, aber Capacitor-Hülle) false: kein Service Worker, keine Installationshinweise. */
export const isWebBuild = () => standalone() && !isNative() && !!document.querySelector('meta[name="strivon:build"][content="web"]');
/** Läuft STRIVON als installierte App (vom Home-Bildschirm gestartet)? */
export const isInstalled = () => isNative() || matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: fullscreen)').matches || navigator.standalone === true;
/** Gerät grob erkennen – nur, um die passende Anleitung zu zeigen. */
function devicePlatform() {
  const ua = navigator.userAgent || '';
  const ios = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (ios) return { os: 'ios', safari: !/CriOS|FxiOS|EdgiOS|OPiOS|GSA\/|DuckDuckGo|YaBrowser/.test(ua) };
  if (/Android/.test(ua)) return { os: 'android', safari: false };
  return { os: 'desktop', safari: /Safari\//.test(ua) && !/Chrome|Chromium|Edg\//.test(ua) };
}

export const pwa = { registration: null, persisted: null, installEvent: null, swError: null };
const changeListeners = new Set();
export function onPwaChange(fn) { changeListeners.add(fn); return () => changeListeners.delete(fn); }
const changed = () => changeListeners.forEach(f => { try { f(); } catch (e) { console.error(e); } });

/** Android/Chrome: gespeichertes Installationsangebot zeigen. Liefert 'accepted', 'dismissed' oder null. */
export async function promptInstall() {
  const ev = pwa.installEvent; if (!ev) return null;
  pwa.installEvent = null; changed();
  try { ev.prompt(); const r = await ev.userChoice; return r?.outcome || null; } catch { return null; }
}

// ---------- Obere Leiste: neue Version bzw. Installationshinweis ----------
function bar(html, onClick) {
  let el = document.getElementById('pwabar');
  if (!el) { el = document.createElement('div'); el.id = 'pwabar'; el.className = 'pwabar glass'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
  el.innerHTML = html; el.hidden = false;
  el.onclick = e => { const b = e.target.closest('[data-pwa]'); if (b) onClick(b.dataset.pwa); };
  return el;
}
const hideBar = () => { const el = document.getElementById('pwabar'); if (el) el.hidden = true; };

// ---------- Neue Version: von selbst übernehmen, in einem ruhigen Moment ----------
// Nach einem Update auf dem Server holt der Browser die neue sw.js im Hintergrund und legt die neuen Dateien ab.
// Übernommen wird sie (Seite neu laden) ohne Rückfrage, sobald es nicht stört: App/Tab im Hintergrund, beim Wechsel
// der Ansicht, gleich nach dem Öffnen (solange noch nichts angetippt wurde) oder nach einigen Minuten ohne Bedienung.
// Nie während eines Trainings, bei offenem Fenster/Dialog, Kamera, Diktat, Timer, Anmeldung oder angefangener Eingabe.
// Gespeichertes geht nicht verloren: vor dem Neuladen schreibt store.persistNow() alles sofort weg.
const PRUEF_MS = 15 * 60e3;   // im Vordergrund so oft nach einer neuen Version schauen
const STILL_MS = 10 * 60e3;   // so lange ohne Bedienung gilt als ruhiger Moment
const START_MS = 45e3;        // so lange nach dem Öffnen wird sofort übernommen, solange nichts angetippt wurde
const DONE_KEY = 'strivon:aktualisiert';
const TIPPEN = 'input, textarea, select, [contenteditable=""], [contenteditable="true"]';
const BESCHAEFTIGT = '#overlay:not([hidden]), [aria-modal="true"], .xr-run, video, .cc-typing, [aria-busy="true"], #toasts button';
const NICHT_HIER = /^#(?:session|onboarding|anmelden|konto)(?!\w)|^#sport[-/]play|[#&]konto=/; // Training, Einrichtung, Anmeldung (auch Rückkehr von Google/Apple)

const geoeffnet = Date.now();
let wantReload = 0, reloading = false, neuLaden = false, angetippt = false, letzteBedienung = 0, durchlassen = false;
const SOFORT_MS = 2000; // so lange nach der Anfrage gilt der ruhige Moment noch, wenn die neue Version übernimmt
const getippt = new Set(); // Eingabefelder, in die jemand etwas eingegeben hat
const geaendert = el => el.type === 'checkbox' || el.type === 'radio' ? el.checked !== el.defaultChecked
  : el.tagName === 'SELECT' ? [...el.options].some(o => o.selected !== o.defaultSelected)
  : el.isContentEditable || el.value !== el.defaultValue;
function eingabeOffen() {
  for (const el of getippt) {
    if (!el.isConnected) getippt.delete(el);
    else if (geaendert(el)) return true;
  }
  return false;
}

/** Wartet eine neue Version darauf, dass diese Seite neu geladen wird? */
const updateWartet = () => neuLaden || !!(pwa.registration?.waiting && navigator.serviceWorker?.controller);

/** Ruhiger Moment fürs Neuladen? navigation: die Ansicht wechselt gerade (Eingaben der alten Ansicht zählen nicht). */
function ruhigerMoment({ navigation = false } = {}) {
  const jetzt = Date.now();
  if (activeSession() || isDictating()) return false;
  if (document.querySelector(BESCHAEFTIGT) || NICHT_HIER.test(location.hash)) return false;
  if (!navigation && eingabeOffen()) return false;
  if (document.hidden || navigation) return true;
  if (!angetippt && jetzt - geoeffnet < START_MS) return true;
  return jetzt - Math.max(letzteBedienung, geoeffnet) >= STILL_MS;
}

function pruefeUpdate(opts) {
  if (reloading || !updateWartet() || !ruhigerMoment(opts)) return false;
  store.persistNow();
  try { sessionStorage.setItem(DONE_KEY, String(Date.now())); } catch { /* egal */ }
  const w = pwa.registration?.waiting;
  if (w && navigator.serviceWorker.controller && !neuLaden) {
    // Neu geladen wird erst, wenn die neue Version wirklich übernommen hat (controllerchange in registerSW). Vorher
    // neu zu laden kann hängen: Der Browser aktiviert sie erst, wenn die alte keine offenen Anfragen mehr hat.
    // Erst die laufende Version kurz wecken (eine Datei aus ihrem Speicher holen): Chrome verliert das Umschalten
    // sonst manchmal, wenn sie gerade schläft und dafür erst gestartet werden muss.
    wantReload = Date.now();
    fetch(new URL('../manifest.webmanifest', import.meta.url), { credentials: 'same-origin' }).then(r => r.text()).catch(() => {})
      .finally(() => { wantReload = Date.now(); w.postMessage({ type: 'SKIP_WAITING' }); });
  } else neuLadenJetzt();
  return true;
}
function neuLadenJetzt() { if (reloading) return; reloading = true; location.reload(); }

function beobachteBedienung() {
  const merk = () => { angetippt = true; letzteBedienung = Date.now(); };
  for (const t of ['pointerdown', 'keydown', 'wheel', 'touchstart']) addEventListener(t, merk, { capture: true, passive: true });
  addEventListener('scroll', () => { letzteBedienung = Date.now(); }, { capture: true, passive: true }); // Lesen/Blättern (auch Scrollen durch die App selbst) zählt nur als „nicht still“
  document.addEventListener('input', e => { const el = e.target; if (el?.matches?.(TIPPEN)) getippt.add(el); }, true);
  // Läuft vor dem Router (main.js meldet seinen hashchange-Hörer erst danach an): beim Ansichtswechsel die neue Version
  // laden – statt die Ansicht noch mit der alten zu zeichnen (deren Anfragen würden das Umschalten nur aufhalten).
  addEventListener('hashchange', e => {
    if (durchlassen) { durchlassen = false; return; }
    const nochmal = !!wantReload && !neuLaden; // hat beim letzten Mal nicht gleich übernommen: Ansicht nicht aufhalten
    if (pruefeUpdate({ navigation: true }) && (!nochmal || reloading)) {
      e.stopImmediatePropagation();
      // Übernimmt die neue Version nicht gleich, die Ansicht doch noch mit der alten zeichnen (Router erneut anstoßen)
      setTimeout(() => { if (!reloading) { durchlassen = true; dispatchEvent(new HashChangeEvent('hashchange', { oldURL: e.oldURL, newURL: e.newURL })); } }, SOFORT_MS);
      return;
    }
    getippt.clear();
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) pruefeUpdate(); });
  setInterval(() => { if (updateWartet()) pruefeUpdate(); }, 30e3);
}

/** Nach dem Neuladen kurz Bescheid geben, sobald die Seite sichtbar ist (erst, wenn die neue Version wirklich läuft). */
function meldeAktualisiert(reg) {
  let t = 0;
  try { t = Number(sessionStorage.getItem(DONE_KEY)) || 0; } catch { /* egal */ }
  if (!t || reg.waiting) return;
  try { sessionStorage.removeItem(DONE_KEY); } catch { /* egal */ }
  if (Date.now() - t > 10 * 60e3) return;
  const zeigen = () => { if (document.hidden) return false; setTimeout(() => toast('STRIVON ist auf dem neuesten Stand.', { type: 'ok', ms: 3500 }), 900); return true; };
  if (!zeigen()) { const f = () => { if (zeigen()) document.removeEventListener('visibilitychange', f); }; document.addEventListener('visibilitychange', f); }
}

const HINT_KEY = 'strivon:install-hint';
function maybeInstallHint() {
  if (isInstalled() || localStorage.getItem(HINT_KEY) || document.getElementById('pwabar')?.hidden === false) return;
  const p = devicePlatform();
  const android = p.os === 'android' && pwa.installEvent;
  if (p.os !== 'ios' && !android) return;
  if (activeSession() || location.hash === '#install') return;
  bar(`${icon('download', 'width="18" height="18"')}<span class="grow"><b>STRIVON als App</b> – ohne App Store, direkt auf den Home-Bildschirm.</span>
    <button class="btn small primary" data-pwa="how">${android ? 'Installieren' : 'So geht’s'}</button><button class="btn small icon ghost" data-pwa="close" aria-label="Hinweis schließen">${icon('x')}</button>`, async act => {
    localStorage.setItem(HINT_KEY, new Date().toISOString());
    hideBar();
    if (act !== 'how') return;
    if (android) { const r = await promptInstall(); if (r === 'accepted') return; }
    location.hash = 'install';
  });
}

// ---------- Start ----------
export function initPWA() {
  if (!isWebBuild()) return;
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); pwa.installEvent = e; changed(); setTimeout(maybeInstallHint, 800); });
  addEventListener('appinstalled', () => { pwa.installEvent = null; localStorage.setItem(HINT_KEY, 'installiert'); hideBar(); changed(); toast('STRIVON ist installiert – du findest die App auf deinem Home-Bildschirm.', { type: 'ok', ms: 6000 }); });
  // Installierte App: Speicher als dauerhaft markieren lassen (der Browser darf ihn dann nicht von selbst leeren).
  if (isInstalled() && navigator.storage?.persist) {
    navigator.storage.persisted().then(p => p || navigator.storage.persist()).then(p => { pwa.persisted = !!p; changed(); }).catch(() => { pwa.persisted = false; changed(); });
  }
  beobachteBedienung();
  registerSW();
  setTimeout(maybeInstallHint, 2500);
}

async function registerSW() {
  // Service Worker gibt es nur über https (oder localhost zum Testen).
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return;
  const swUrl = new URL('../sw.js', import.meta.url).href;
  // Lief diese Seite schon mit einer STRIVON-Version? Dann muss sie nach einem Versionswechsel neu laden.
  // (Beim ersten Besuch oder nach einem fremden Service Worker passen die geladenen Dateien bereits.)
  const eigenerSW = navigator.serviceWorker.controller?.scriptURL === swUrl;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (wantReload && Date.now() - wantReload < SOFORT_MS) { neuLadenJetzt(); return; }
    // Später übernommen (die alte Version hatte noch Anfragen offen) oder von einem anderen Tab: erst beim nächsten
    // ruhigen Moment neu laden – die geladenen Dateien passen nicht mehr zur neuen Version im Speicher.
    if (wantReload || eigenerSW) { neuLaden = true; pruefeUpdate(); }
  });
  try {
    const reg = await navigator.serviceWorker.register(swUrl, { scope: new URL('../', import.meta.url).href });
    pwa.registration = reg; changed();
    meldeAktualisiert(reg);
    reg.addEventListener('updatefound', () => {
      const nw = reg.installing; if (!nw) return;
      nw.addEventListener('statechange', () => { if (nw.state === 'installed') setTimeout(pruefeUpdate, 1200); }); // kurz warten: löst STRIVON einen fremden Service Worker ab, übernimmt es sofort und nichts wartet mehr
    });
    pruefeUpdate();
    // Die App bleibt oft lange geöffnet: regelmäßig, beim Zurückkehren und wieder mit Netz nach einer neuen Version schauen.
    let zuletzt = Date.now();
    const nachschauen = (abstand = 0) => { if (Date.now() - zuletzt < abstand) return; zuletzt = Date.now(); reg.update().catch(() => {}); };
    setTimeout(() => nachschauen(), 5000);
    setInterval(() => { if (!document.hidden) nachschauen(PRUEF_MS); }, 60e3);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) nachschauen(5 * 60e3); });
    addEventListener('online', () => nachschauen(5 * 60e3));
  } catch (e) {
    pwa.swError = String(e?.message || e).slice(0, 200); changed();
  }
}

// ---------- Ansicht „App auf dem Handy installieren“ ----------
export function installGuideHTML() {
  const p = devicePlatform(), installed = isInstalled();
  const secure = window.isSecureContext;
  const step = (n, t) => `<li class="inst-step"><span class="inst-n">${n}</span><span>${t}</span></li>`;
  const ios = `<div class="card" ${p.os === 'ios' ? '' : 'style="margin-top:12px"'}><h3>iPhone und iPad</h3>
      <ol class="inst-steps">${step(1, 'Öffne STRIVON in <b>Safari</b> (diese Seite).')}${step(2, `Tippe auf das <b>Teilen-Symbol</b> ${icon('share', 'width="16" height="16" style="vertical-align:-3px"')} – unten in der Leiste, auf dem iPad oben rechts.`)}${step(3, 'Wähle <b>„Zum Home-Bildschirm“</b> (eventuell etwas nach unten scrollen).')}${step(4, 'Tippe oben rechts auf <b>„Hinzufügen“</b>. STRIVON erscheint als App-Symbol.')}</ol>
      ${p.os === 'ios' && !p.safari ? '<p class="note" style="margin-top:8px">Du nutzt gerade einen anderen Browser als Safari. Ab iOS 16.4 geht es dort meist auch über das Teilen-Menü – am zuverlässigsten ist Safari.</p>' : ''}</div>`;
  const android = `<div class="card" ${p.os === 'android' ? '' : 'style="margin-top:12px"'}><h3>Android</h3>
      ${pwa.installEvent ? `<button class="btn primary" data-act="install" style="margin-top:8px">${icon('download')}Jetzt installieren</button>` : ''}
      <ol class="inst-steps">${step(1, 'Öffne STRIVON in <b>Chrome</b>.')}${step(2, 'Tippe oben rechts auf das <b>Menü ⋮</b>.')}${step(3, 'Wähle <b>„App installieren“</b> bzw. <b>„Zum Startbildschirm hinzufügen“</b> und bestätige.')}</ol></div>`;
  const desktop = `<div class="card" style="margin-top:12px"><h3>Computer</h3><p class="small" style="margin-top:6px">Chrome oder Edge: Symbol „Installieren“ rechts in der Adressleiste. Safari auf dem Mac (ab macOS 14): Menü „Ablage“ → „Zum Dock hinzufügen“.</p>
      ${p.os === 'desktop' && pwa.installEvent ? `<button class="btn primary" data-act="install" style="margin-top:8px">${icon('download')}Jetzt installieren</button>` : ''}</div>`;
  const order = p.os === 'android' ? [android, ios, desktop] : p.os === 'ios' ? [ios, android, desktop] : [desktop.replace('style="margin-top:12px"', ''), ios, android];
  const status = installed
    ? `<div class="card"><div class="row"><span class="pill acc">${icon('check', 'width="12" height="12"')} Installiert</span></div><p class="small" style="margin-top:8px">Du nutzt STRIVON gerade als App vom Home-Bildschirm.${pwa.persisted === true ? ' Der Speicher ist als dauerhaft markiert – das System löscht deine Daten nicht von selbst.' : pwa.persisted === false ? ' Das System hat dauerhaften Speicher nicht bestätigt – exportiere deine Daten ab und zu (Profil → Datenschutz &amp; Daten).' : ''}</p></div>`
    : '';
  return `${status}
    <div class="card" ${installed ? 'style="margin-top:12px"' : ''}><h3>Ohne App Store</h3>
      <p class="small" style="margin-top:6px">STRIVON ist eine <b>Web-App</b>: Du legst sie direkt aus dem Browser auf deinen Home-Bildschirm. Sie startet dann wie eine App – im Vollbild, mit eigenem Symbol – und funktioniert nach dem ersten Öffnen auch ohne Internet. Kein App Store, kein Konto, kostenlos.</p>
      ${secure ? '' : '<p class="note warn" style="margin-top:8px">Diese Adresse ist nicht verschlüsselt (http). Hinzufügen geht trotzdem, aber ohne Offline-Funktion. Für die volle App die https-Adresse von STRIVON öffnen.</p>'}</div>
    ${installed ? '' : `<div style="margin-top:12px">${order.join('')}</div>`}
    <div class="card" style="margin-top:12px"><h3>Gut zu wissen</h3><ul class="small" style="margin-top:6px">
      <li><b>Deine Daten bleiben auf deinem Gerät.</b> STRIVON überträgt deine Einträge nicht an den Server.</li>
      <li><b>Die App hat einen eigenen Speicher.</b> Auf dem iPhone ist er von Safari getrennt: Was du im Safari-Tab eingetragen hast, ist in der App nicht automatisch da. Am besten zuerst installieren, dann loslegen. Schon Daten im Browser? Dort unter Profil → Datenschutz &amp; Daten exportieren und in der App importieren.</li>
      <li><b>Updates kommen von selbst.</b> STRIVON lädt eine neue Version in einer ruhigen Minute, ohne dass du etwas tun musst – nie während eines laufenden Trainings oder mitten in einer Eingabe.</li>
      <li>Eine Version im App Store oder Play Store gibt es nicht.</li></ul></div>`;
}
