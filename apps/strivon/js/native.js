// STRIVON als iOS-App (App Store): Die App ist eine Capacitor-Hülle (apps/strivon-ios) um genau diese Web-App.
// Dieses Modul ist die einzige Stelle, die von der Hülle weiß – Erkennung, Server-Adresse, Sitzung im Schlüsselbund
// und die Aufrufe der nativen Plugins (StrivonNative, PushNotifications, App, StatusBar, SplashScreen, Haptics,
// BackgroundGeolocation). In der Web-Version und in Claude ist isNative() false: Es wird nichts geladen, kein Aufruf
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
/** Adresse einer Seite der Web-Version (z. B. Datenschutz), um sie aus der App im Browser zu öffnen. */
export const webUrl = (hash = '') => `${nativeServer() || location.origin}/${hash ? `#${String(hash).replace(/^#/, '')}` : ''}`;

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
export async function tresorLesen(schluessel) {
  if (!isNative()) return null;
  if (memo.has(schluessel)) return memo.get(schluessel);
  try {
    const r = await nativeCall('StrivonNative', 'tresorLesen', { schluessel });
    const v = typeof r?.wert === 'string' && r.wert ? r.wert : null;
    memo.set(schluessel, v);
    return v;
  } catch { return null; } // nicht merken: beim nächsten Aufruf erneut versuchen
}
export async function tresorSetzen(schluessel, wert) {
  if (!isNative()) return;
  memo.set(schluessel, wert || null);
  try { await nativeCall('StrivonNative', 'tresorSetzen', { schluessel, wert: String(wert) }); } catch (e) { console.warn('Tresor', e?.message); }
}
export async function tresorLoeschen(schluessel) {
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
export const appInfoVersion = () => appVersion;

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
export function haptic(style = 'LIGHT') {
  if (!isNative()) { try { navigator.vibrate?.(4); } catch { /* */ } return; }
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

// ------------------------------------------------------------------ Apple Health (StrivonNative)
export async function healthVerfuegbar() {
  try { return !!(await nativeCall('StrivonNative', 'healthVerfuegbar'))?.verfuegbar; } catch { return false; }
}
export const healthErlauben = () => nativeCall('StrivonNative', 'healthErlauben');
export const healthLesen = tage => nativeCall('StrivonNative', 'healthLesen', { tage: Math.max(1, Math.min(14, Math.round(tage) || 1)) });
export const healthHintergrund = an => nativeCall('StrivonNative', 'healthHintergrund', { an: !!an });

// ------------------------------------------------------------------ In-App-Käufe (StoreKit 2 über StrivonNative)
export const iapProdukte = ids => nativeCall('StrivonNative', 'iapProdukte', { ids });
export const iapKaufen = (id, appAccountToken) => nativeCall('StrivonNative', 'iapKaufen', appAccountToken ? { id, appAccountToken } : { id });
export const iapWiederherstellen = () => nativeCall('StrivonNative', 'iapWiederherstellen');
export const iapVerwalten = () => nativeCall('StrivonNative', 'iapVerwalten');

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

// ------------------------------------------------------------------ GPS im Hintergrund (Bildschirm gesperrt)
/** Startet eine Standort-Beobachtung, die auch bei gesperrtem Bildschirm weiterläuft. Gibt stop() zurück oder null. */
export async function gpsBeobachten(onLoc, onErr, { distanceFilter = 0 } = {}) {
  const P = (await plugin('BackgroundGeolocation'))?.P;
  if (!P || !await hasPlugin('BackgroundGeolocation')) return null;
  try {
    const id = await P.addWatcher({
      backgroundMessage: 'STRIVON zeichnet deine Aktivität auf.', backgroundTitle: 'Aufzeichnung läuft',
      requestPermissions: true, stale: false, distanceFilter
    }, (loc, err) => { if (err) onErr?.(err); else if (loc) onLoc(loc); });
    return () => { P.removeWatcher({ id }).catch(() => {}); };
  } catch (e) { onErr?.(e); return null; }
}
export const gpsEinstellungen = () => nativeCall('BackgroundGeolocation', 'openSettings').catch(() => {});
/** Plugin-Standort → Form von navigator.geolocation (coords, timestamp), damit gpsrec.js beides gleich auswertet. */
export function nativeLocToPos(loc) {
  if (!loc || !Number.isFinite(loc.latitude) || !Number.isFinite(loc.longitude) || Math.abs(loc.latitude) > 90 || Math.abs(loc.longitude) > 180) return null;
  return {
    coords: { latitude: loc.latitude, longitude: loc.longitude, accuracy: Number.isFinite(loc.accuracy) ? loc.accuracy : Infinity, altitude: Number.isFinite(loc.altitude) ? loc.altitude : null },
    timestamp: Number.isFinite(loc.time) ? loc.time : Date.now()
  };
}

// ------------------------------------------------------------------ Start der App
let started = false;
/** Einmal beim Start (main.js): Statusleiste, Rückkehr in die App, Tipp auf Mitteilungen, Kauf-Updates, Links. */
export async function initNative({ onOpenUrl } = {}) {
  if (!isNative() || started) return;
  started = true;
  document.documentElement.classList.add('is-native');
  loadAppInfo();
  statusBar(document.documentElement.dataset.theme);
  document.addEventListener('strivon:theme', e => statusBar(e.detail?.theme || document.documentElement.dataset.theme));
  // Rückkehr in die App: Ansichten können frische Daten holen (Health-Abgleich, Premium-Stand)
  onNative('App', 'appStateChange', s => { if (s?.isActive) document.dispatchEvent(new CustomEvent('strivon:resume')); });
  // Tipp auf eine Mitteilung (Coach, Erinnerung): passende Ansicht öffnen
  onNative('PushNotifications', 'pushNotificationActionPerformed', a => {
    const url = a?.notification?.data?.url || a?.notification?.data?.aps?.url || '';
    try { const u = new URL(url || '#coach', location.href); onOpenUrl?.(u.hash ? u.hash.slice(1) : 'coach'); } catch { onOpenUrl?.('coach'); }
  });
  onNative('StrivonNative', 'healthGeaendert', () => document.dispatchEvent(new CustomEvent('strivon:health-geaendert')));
  onNative('StrivonNative', 'iapAktualisiert', d => { if (d?.jws) document.dispatchEvent(new CustomEvent('strivon:iap', { detail: { jws: d.jws } })); });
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
