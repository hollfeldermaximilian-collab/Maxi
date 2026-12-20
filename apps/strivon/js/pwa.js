// Web-App auf dem Handy (nur eigene Webseite, gebaut mit tools/build-web.sh):
// Service Worker für den Start ohne Internet, Hinweis auf neue Versionen, Installationshilfe.
// In Claude (Artifact) passiert hier nichts – dort gibt es weder sw.js noch die Kennung im HTML.
import { standalone } from './platform.js';
import { isNative } from './native.js';
import { store } from './store.js';
import { activeSession } from './app.js';
import { icon, toast } from './ui.js';

/** true nur in der Web-Version (build-web.sh setzt <meta name="strivon:build" content="web">).
 *  In der iOS-App (gleicher Build, aber Capacitor-Hülle) false: kein Service Worker, keine Installationshinweise. */
export const isWebBuild = () => standalone() && !isNative() && !!document.querySelector('meta[name="strivon:build"][content="web"]');
/** Läuft STRIVON als installierte App (vom Home-Bildschirm gestartet)? */
export const isInstalled = () => isNative() || matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: fullscreen)').matches || navigator.standalone === true;
/** Gerät grob erkennen – nur, um die passende Anleitung zu zeigen. */
export function devicePlatform() {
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

let updateShown = false, updateLater = false, wantReload = false, offSessionWatch = null;
function offerUpdate() {
  const reg = pwa.registration;
  if (!reg?.waiting || !navigator.serviceWorker.controller || updateShown || updateLater) return;
  // Nie während eines laufenden Trainings: erst danach anbieten.
  if (activeSession()) {
    offSessionWatch ||= store.on(c => { if ((c === 'sessions' || c === '*') && !activeSession()) { offSessionWatch?.(); offSessionWatch = null; offerUpdate(); } });
    return;
  }
  updateShown = true;
  bar(`${icon('info', 'width="18" height="18"')}<span class="grow">Neue Version von STRIVON verfügbar.</span>
    <button class="btn small primary" data-pwa="reload">Neu laden</button><button class="btn small ghost" data-pwa="later">Später</button>`, act => {
    if (act === 'later') { updateLater = true; hideBar(); return; }
    if (activeSession()) { toast('Bitte erst das laufende Training beenden.', { type: 'err' }); return; }
    store.persistNow();
    const w = pwa.registration?.waiting;
    if (!w) { location.reload(); return; }
    wantReload = true; w.postMessage({ type: 'SKIP_WAITING' });
    hideBar();
  });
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
  registerSW();
  setTimeout(maybeInstallHint, 2500);
}

async function registerSW() {
  // Service Worker gibt es nur über https (oder localhost zum Testen).
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return;
  try {
    const reg = await navigator.serviceWorker.register(new URL('../sw.js', import.meta.url).href, { scope: new URL('../', import.meta.url).href });
    pwa.registration = reg; changed();
    offerUpdate();
    reg.addEventListener('updatefound', () => {
      const nw = reg.installing; if (!nw) return;
      nw.addEventListener('statechange', () => { if (nw.state === 'installed') setTimeout(offerUpdate, 1200); }); // kurz warten: löst STRIVON einen fremden Service Worker ab, übernimmt es sofort und nichts wartet mehr
    });
    // Die App bleibt auf dem Handy oft lange geöffnet: beim Zurückkehren nach neuer Version schauen.
    let last = Date.now();
    document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - last > 30 * 60e3) { last = Date.now(); reg.update().catch(() => {}); } });
    let reloading = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (wantReload && !reloading) { reloading = true; location.reload(); } });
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
      <li><b>Updates kommen von selbst.</b> Gibt es eine neue Version, erscheint oben „Neu laden“ – nie während eines laufenden Trainings.</li>
      <li>Eine Version im App Store oder Play Store gibt es nicht.</li></ul></div>`;
}
