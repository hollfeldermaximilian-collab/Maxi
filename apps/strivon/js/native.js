// STRIVON als iOS-App (App Store): Die App ist eine Capacitor-Hülle (apps/strivon-ios) um genau diese Web-App.
// Dieses Modul ist die einzige Stelle, die von der Hülle weiß – Erkennung, Server-Adresse, Sitzung im Schlüsselbund
// und die Aufrufe der nativen Plugins (StrivonNative, PushNotifications, App, StatusBar, SplashScreen, Haptics).
// In der Web-Version und in Claude ist isNative() false: Es wird nichts geladen, kein Aufruf
// wirft unerwartet, alles fällt auf den Web-Weg zurück.
import { NATIVE_SERVER, NATIVE_APNS_SANDBOX } from './native-config.js';

/** Läuft STRIVON gerade in der iOS-App? (synchron, ohne etwas zu laden) */
export function isNative() {
  try {
    const C = window.Capacitor;
    if (typeof C?.isNativePlatform === 'function') return !!C.isNativePlatform();
    return !!(C && window.webkit?.messageHandlers?.bridge);
  } catch { return false; }
}

/** Adresse des STRIVON-Servers (nur App; Web: '' = gleiche Herkunft). */
export const nativeServer = () => (isNative() ? String(NATIVE_SERVER || '').trim().replace(/\/+$/, '') : '');
/** Basis aller Konto-Aufrufe: Web relativ (/konto/), App absolut (https://…/konto/). */
export const apiBase = () => `${nativeServer()}/konto/`;
/** Entwickler-Build (Push über Apples Test-Server)? */
export const apnsSandbox = () => !!NATIVE_APNS_SANDBOX;

// ------------------------------------------------------------------ Plugins
let corePromise = null;
const core = () => (corePromise ||= import('./vendor/capacitor-core.js'));
const proxies = new Map();

/** Plugin-Proxy (registerPlugin aus @capacitor/core) als { P } oder null außerhalb der App.
 *  Wichtig: Den Proxy nie direkt aus einer async-Funktion zurückgeben – await fragt sonst P.then() ab, das Capacitor
 *  als Plugin-Methode behandelt (die nie antwortet). Darum die Hülle { P }. */
export async function plugin(name) {
  if (!isNative()) return null;
  try {
    const c = await core();
    if (!proxies.has(name)) proxies.set(name, c.registerPlugin(name));
    return { P: proxies.get(name) };
  } catch { return null; }
}
/** Ist ein natives Plugin in dieser App-Version eingebaut? */
export async function hasPlugin(name) {
  if (!isNative()) return false;
  try { await core(); return !!window.Capacitor?.isPluginAvailable?.(name); } catch { return false; }
}

const CODES = { UNIMPLEMENTED: 'unavailable', UNAVAILABLE: 'unavailable' };
const CANCEL = /^(abgebrochen|cancel+ed|canceled|user_?cancel+ed|1001)$/i;
function normalize(e) {
  const raw = String(e?.code ?? e?.errorCode ?? '').trim();
  const code = CODES[raw] || (CANCEL.test(raw) || /abgebrochen|cancel/i.test(String(e?.message || '')) ? 'abgebrochen' : raw ? raw.toLowerCase() : 'native');
  return { code, message: code === 'unavailable' ? 'Diese Funktion gibt es in dieser App-Version nicht.' : code === 'abgebrochen' ? 'Abgebrochen.' : String(e?.message || e || 'Unbekannter Fehler.').slice(0, 300), native: true };
}
/** Methode eines nativen Plugins aufrufen; Fehler kommen einheitlich als {code, message}. */
export async function nativeCall(name, method, options) {
  const P = (await plugin(name))?.P;
  if (!P) throw { code: 'unavailable', message: 'Nur in der STRIVON-App verfügbar.' };
  try { return await P[method](options); } catch (e) { throw normalize(e); }
}
/** Auf ein Ereignis eines Plugins hören; gibt eine Funktion zum Abmelden zurück (Web: tut nichts). */
// ------------------------------------------------------------------ Tastatur (iOS-App)
let kbHoehe = 0;

/** Tastaturhöhe übernehmen: der sichtbare Bereich (--vv-h) endet über der Tastatur, kb-open blendet die Leiste aus. */
export function tastatur(h, root = document.documentElement, fensterHoehe = window.innerHeight) {
  kbHoehe = Math.max(0, Math.round(h || 0));
  root.classList.toggle('kb-open', kbHoehe > 0);
  root.style.setProperty('--kb-h', `${kbHoehe}px`);
  root.style.setProperty('--vv-top', '0px');
  root.style.setProperty('--vv-h', `${Math.max(160, fensterHoehe - kbHoehe)}px`);
  if (kbHoehe > 0 && typeof document !== 'undefined') zeigeFokus();
  return kbHoehe;
}

/** Das gerade bearbeitete Feld sichtbar über der Tastatur halten (in Fenstern scrollt das Fenster selbst). */
function zeigeFokus() {
  const el = document.activeElement;
  if (!el || !(/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable)) return;
  setTimeout(() => {
    if (el.closest?.('.overlay')) { el.scrollIntoView?.({ block: 'nearest' }); return; }
    // Coach-Vollansicht: Eingabe klebt über der Tastatur, die neuesten Nachrichten direkt darüber zeigen
    if (el.closest?.('.coach-form')) { window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'smooth' }); return; }
    const r = el.getBoundingClientRect();
    const frei = window.innerHeight - kbHoehe - 16;
    if (r.bottom > frei) window.scrollBy({ top: r.bottom - frei, behavior: 'smooth' });
    else if (r.top < 8) window.scrollBy({ top: r.top - 72, behavior: 'smooth' });
  }, 80);
}

export async function onNative(name, event, fn) {
  const P = (await plugin(name))?.P;
  if (!P) return () => {};
  try {
    const h = await P.addListener(event, d => { try { fn(d); } catch (e) { console.error(e); } });
    return () => { off(h) };
  } catch { return () => {}; }
}

/** Listener sicher entfernen (auch wenn das Plugin dabei ablehnt – nie als unbehandelter Fehler). */
function off(h) { try { Promise.resolve(h?.remove?.()).catch(() => {}); } catch { /* */ } }

// ------------------------------------------------------------------ Tresor (iOS-Schlüsselbund) – z. B. die Sitzung
const memo = new Map();
async function tresorLesen(schluessel) {
  if (!isNative()) return null;
  if (memo.has(schluessel)) return memo.get(schluessel);
  try {
    const r = await nativeCall('StrivonNative', 'tresorLesen', { schluessel });
    const v = typeof r?.wert === 'string' && r.wert ? r.wert : null;
    memo.set(schluessel, v);
    return v;
  } catch { return null; } // nicht merken: beim nächsten Aufruf erneut versuchen
}
async function tresorSetzen(schluessel, wert) {
  if (!isNative()) return;
  memo.set(schluessel, wert || null);
  try { await nativeCall('StrivonNative', 'tresorSetzen', { schluessel, wert: String(wert) }); } catch (e) { console.warn('Tresor', e?.message); }
}
async function tresorLoeschen(schluessel) {
  if (!isNative()) return;
  memo.set(schluessel, null);
  try { await nativeCall('StrivonNative', 'tresorLoeschen', { schluessel }); } catch { /* */ }
}
/** Anmeldung der App: Sitzungs-Token (Bearer) im Schlüsselbund. */
export const sitzung = {
  get: () => tresorLesen('sitzung'),
  set: v => tresorSetzen('sitzung', v),
  clear: () => tresorLoeschen('sitzung')
};

// ------------------------------------------------------------------ App, Statusleiste, Startbild, Haptik
let appVersion = null;
/** Kennung für den Server: ios/<App-Version>. */
export const clientId = () => `ios/${appVersion || '0'}`;
async function loadAppInfo() {
  try { const i = await nativeCall('App', 'getInfo'); appVersion = String(i?.version || '').slice(0, 20) || null; } catch { /* bleibt ios/0 */ }
  return appVersion;
}

async function statusBar(theme) {
  // Dunkles Design → helle Schrift (Style DARK), helles Design → dunkle Schrift (Style LIGHT)
  const style = theme === 'light' ? 'LIGHT' : 'DARK';
  if (await hasPlugin('StatusBar')) { try { await nativeCall('StatusBar', 'setStyle', { style }); return; } catch { /* weiter */ } }
  if (await hasPlugin('SystemBars')) { try { await nativeCall('SystemBars', 'setStyle', { style }); } catch { /* */ } }
}
/** Startbild ausblenden (nach der ersten Ansicht). */
export async function hideSplash() {
  if (!isNative()) return;
  try { await nativeCall('SplashScreen', 'hide', { fadeOutDuration: 200 }); } catch { /* */ }
}
/** Kurzes haptisches Feedback (App); im Web navigator.vibrate, wo es das gibt. */
let lastHaptic = 0;
export function haptic(style = 'LIGHT') {
  if (!isNative()) { try { navigator.vibrate?.(4); } catch { /* */ } return; }
  const now = performance.now();
  if (now - lastHaptic < 60) return; // entprellt: ein Antippen = ein Impuls
  lastHaptic = now;
  nativeCall('Haptics', 'impact', { style }).catch(() => {});
}
/** Fremde Adresse im System-Browser (Safari) öffnen – in der App nie in der App-Ansicht. */
export function openExternal(url) {
  try { window.open(url, '_blank', 'noopener'); } catch { location.href = url; }
}

// ------------------------------------------------------------------ Push (APNs)
const PERM = { granted: 'granted', denied: 'denied' };
/** Erlaubnis für Mitteilungen ohne nachzufragen: 'granted' | 'denied' | 'default'. */
export async function pushErlaubnis() {
  try { const p = await nativeCall('PushNotifications', 'checkPermissions'); return PERM[p?.receive] || 'default'; } catch { return 'default'; }
}
/** APNs-Gerätetoken holen (fragt bei Bedarf nach der Erlaubnis – nur aus einem Tipp heraus aufrufen). */
export async function apnsToken({ ask = true } = {}) {
  const P = (await plugin('PushNotifications'))?.P;
  if (!P) throw { code: 'push_unavailable', message: 'Mitteilungen gibt es nur in der STRIVON-App.' };
  let perm;
  try { perm = await P.checkPermissions(); } catch (e) { throw normalize(e); }
  if (perm?.receive !== 'granted') {
    if (!ask) return null;
    try { perm = await P.requestPermissions(); } catch (e) { throw normalize(e); }
  }
  if (perm?.receive !== 'granted') throw { code: 'push_denied', message: 'Mitteilungen sind für STRIVON nicht erlaubt (iPhone: Einstellungen › Mitteilungen › STRIVON).' };
  const cached = await tresorLesen('apns_token');
  const token = await new Promise((resolve, reject) => {
    let done = false, timer = 0;
    const subs = [];
    const finish = (ok, v) => {
      if (done) return; done = true; clearTimeout(timer);
      subs.forEach(h => { off(h) });
      ok ? resolve(v) : reject(v);
    };
    Promise.all([
      P.addListener('registration', d => finish(true, String(d?.value || ''))),
      P.addListener('registrationError', e => finish(false, { code: 'push_unavailable', message: `Anmeldung beim Push-Dienst fehlgeschlagen${e?.error ? `: ${String(e.error).slice(0, 120)}` : ''}.` }))
    ]).then(hs => {
      subs.push(...hs);
      if (done) { hs.forEach(h => { off(h) }); return; }
      timer = setTimeout(() => (cached ? finish(true, cached) : finish(false, { code: 'push_unavailable', message: 'Der Push-Dienst hat nicht geantwortet. Bitte später erneut versuchen.' })), 12000);
      return P.register();
    }).catch(e => finish(false, normalize(e)));
  });
  if (!/^[0-9a-f]{32,200}$/i.test(token)) throw { code: 'push_unavailable', message: 'Ungültiges Gerätetoken vom Push-Dienst.' };
  if (token !== cached) await tresorSetzen('apns_token', token);
  return token;
}
/** Zuletzt bekanntes Gerätetoken (ohne Nachfrage), sonst null. */
export const apnsTokenBekannt = () => tresorLesen('apns_token');
/** Zahl am App-Symbol (ungelesene Nachrichten): App über StrivonErinnerungen, installierte Web-App über die Badging-API. */
export async function appBadge(n) {
  const zahl = Math.max(0, Math.round(Number(n) || 0));
  if (isNative()) { try { await nativeCall('StrivonErinnerungen', 'badge', { zahl }); } catch { /* ältere App-Version */ } return; }
  try { if (zahl && navigator.setAppBadge) await navigator.setAppBadge(zahl); else if (navigator.clearAppBadge) await navigator.clearAppBadge(); } catch { /* nicht unterstützt */ }
}
/** Lokale Test-Mitteilung in 3 s (ohne Server) → {ok, erlaubnis}; wirft bei älteren App-Versionen. */
export const mitteilungTesten = (titel, text) => nativeCall('StrivonErinnerungen', 'testen', { titel, text });
/** iOS-Einstellungen › Mitteilungen › STRIVON öffnen → {ok}. */
export const mitteilungsEinstellungen = () => nativeCall('StrivonErinnerungen', 'einstellungenOeffnen');

// ------------------------------------------------------------------ Apple Health (StrivonNative)
export async function healthVerfuegbar() {
  try { return !!(await nativeCall('StrivonNative', 'healthVerfuegbar'))?.verfuegbar; } catch { return false; }
}
export const healthErlauben = () => nativeCall('StrivonNative', 'healthErlauben');
export const healthLesen = tage => nativeCall('StrivonNative', 'healthLesen', { tage: Math.max(1, Math.min(14, Math.round(tage) || 1)) });
export const healthHintergrund = an => nativeCall('StrivonNative', 'healthHintergrund', { an: !!an });

// ------------------------------------------------------------------ Erkennung auf dem Gerät (Apple Vision): ohne Server, ohne Kosten
/** Essensfoto einordnen → { labels:[{id, conf}] } (englische Vision-Bildklassen). bild = JPEG als Base64. */
export const essenErkennen = bild => nativeCall('StrivonNative', 'essenErkennen', { bild });
/** Text auf dem Foto lesen → { zeilen:[{text, conf, x, y, w, h}] } (normiert, Ursprung oben links). */
export const textErkennen = bild => nativeCall('StrivonNative', 'textErkennen', { bild });
/** Nativer Strichcode-Scanner (AVFoundation) → { code, typ } oder { manuell: true }. Fehler: abgebrochen,
 *  kamera_verweigert, belegt, unavailable (ältere App-Version ohne Scanner → Web-Kamera nutzen). */
export const barcodeScannen = () => nativeCall('StrivonNative', 'barcodeScannen');

// ------------------------------------------------------------------ Home-Bildschirm-Widgets (StrivonWidgets)
/** Datenstand der Widgets (JSON-Text) in den App-Group-Speicher dieses iPhones schreiben; null löscht ihn. Bleibt auf dem Gerät. */
/**
 * Pause auf Sperrbildschirm/Dynamic Island (Live Activity, iOS 16.1+). info = { ende (ISO), gesamt (s), titel, uebung, satz, naechste }
 * oder null zum Beenden. Ohne iPhone-App bzw. in älteren App-Versionen passiert still nichts.
 */
let pauseLaeuft = false; // nur zur Auskunft; das Beenden räumt immer alle Pausen-Anzeigen ab
export async function pauseAnzeige(info) {
  if (!isNative()) return false;
  try {
    if (!info) { await nativeCall('StrivonNative', 'pauseBeenden'); pauseLaeuft = false; return true; } // beendet auch Reste nach einem Neustart der App
    const r = await nativeCall('StrivonNative', 'pauseZeigen', { ende: Date.parse(info.ende) / 1000, gesamt: Math.round(info.gesamt || 60),
      titel: String(info.titel || 'Training').slice(0, 60), uebung: String(info.uebung || '').slice(0, 60), satz: String(info.satz || '').slice(0, 30), naechste: String(info.naechste || '').slice(0, 60) });
    pauseLaeuft = !!r?.aktiv;
    return pauseLaeuft;
  } catch { return false; } // ältere App ohne Live Activity oder in iOS abgeschaltet
}
export const widgetDatenSetzen = text => nativeCall('StrivonNative', 'widgetDatenSetzen', { daten: text == null ? null : String(text) });
/** Links in die App (strivon://…, z. B. Tipp auf ein Widget) – beim Kaltstart und solange die App läuft. fn(url).
 *  Beim Kaltstart melden sich derselbe Link als Ereignis und als Start-Adresse: er wird nur einmal weitergegeben. */
export async function onAppLink(fn) {
  if (!isNative()) return () => {};
  let zuletzt = '', zeit = 0;
  const einmal = url => {
    const u = String(url || '');
    if (!u || (u === zuletzt && Date.now() - zeit < 4000)) return;
    zuletzt = u; zeit = Date.now();
    try { fn(u); } catch (e) { console.error(e); }
  };
  const ab = await onNative('App', 'appUrlOpen', d => einmal(d?.url));
  try { einmal((await nativeCall('App', 'getLaunchUrl'))?.url); } catch { /* keine Start-Adresse */ }
  return ab;
}

// ------------------------------------------------------------------ Anmeldung
/** „Mit Apple anmelden“ (nativ). nonce roh; das Plugin schickt sha256(nonce) an Apple. */
export const appleAnmelden = nonce => nativeCall('StrivonNative', 'appleAnmelden', { nonce });
/** Web-Anmeldung (Google) in ASWebAuthenticationSession; liefert die Rückruf-Adresse strivon://anmeldung?… */
export const webAnmelden = url => nativeCall('StrivonNative', 'webAnmelden', { url, schema: 'strivon' });
/** Zufälliger Einmalwert (hex) für Apple-Anmeldung. */
export function zufall(bytes = 32) {
  const a = new Uint8Array(bytes); crypto.getRandomValues(a);
  return [...a].map(b => b.toString(16).padStart(2, '0')).join('');
}

// ------------------------------------------------------------------ Start der App
let started = false;
/** Einmal beim Start (main.js): Statusleiste, Rückkehr in die App, Tipp auf Mitteilungen, Links. */
export async function initNative({ onOpenUrl } = {}) {
  if (!isNative() || started) return;
  started = true;
  document.documentElement.classList.add('is-native');
  // Wie eine App: kein Zoomen per Doppeltipp oder Zwei-Finger-Geste, kein Kontextmenü bei langem Druck
  // (außer in Eingabefeldern und Chat-Texten, wo Kopieren und Einfügen gebraucht wird).
  document.querySelector('meta[name=viewport]')?.setAttribute('content', 'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover, interactive-widget=resizes-content');
  document.addEventListener('contextmenu', e => { if (!e.target.closest?.('input, textarea, [contenteditable], .selectable, .msg, .cm-bub')) e.preventDefault(); });
  loadAppInfo();
  statusBar(document.documentElement.dataset.theme);
  document.addEventListener('strivon:theme', e => statusBar(e.detail?.theme || document.documentElement.dataset.theme));
  // Rückkehr in die App: Ansichten können frische Daten holen (z. B. Health-Abgleich)
  onNative('App', 'appStateChange', s => { if (s?.isActive) document.dispatchEvent(new CustomEvent('strivon:resume')); });
  // Tipp auf eine Mitteilung (Coach, Erinnerung): passende Ansicht öffnen
  onNative('PushNotifications', 'pushNotificationActionPerformed', a => {
    const url = a?.notification?.data?.url || a?.notification?.data?.aps?.url || '';
    try { const u = new URL(url || '#coach', location.href); onOpenUrl?.(u.hash ? u.hash.slice(1) : 'coach'); } catch { onOpenUrl?.('coach'); }
  });
  // Tastatur wie in nativen Apps: keine Leiste mit Pfeilen/„Fertig“ darüber. Die App kennt die Tastaturhöhe selbst
  // (Keyboard resize „none“) und legt Fenster, Chat-Eingabe und das gerade bearbeitete Feld direkt darüber.
  hasPlugin('Keyboard').then(ok => { if (ok) nativeCall('Keyboard', 'setAccessoryBarVisible', { isVisible: false }).catch(() => {}); });
  onNative('Keyboard', 'keyboardWillShow', d => tastatur(Number(d?.keyboardHeight) || 0));
  onNative('Keyboard', 'keyboardWillHide', () => tastatur(0));
  document.addEventListener('focusin', () => { if (kbHoehe > 0) zeigeFokus(); });
  onNative('StrivonNative', 'healthGeaendert', () => document.dispatchEvent(new CustomEvent('strivon:health-geaendert')));
  // Fremde Links nie in der App-Ansicht öffnen, sondern in Safari
  document.addEventListener('click', e => {
    const a = e.target.closest?.('a[href]');
    if (!a || e.defaultPrevented) return;
    const href = a.getAttribute('href') || '';
    if (!/^https?:\/\//i.test(href)) return;
    try { if (new URL(href).origin === location.origin) return; } catch { return; }
    e.preventDefault();
    openExternal(href);
  }, true);
}
