// Plattform-Fähigkeiten des Claude-Artifact-Hosts. Alles optional: fehlt eine Fähigkeit,
// funktioniert die App lokal weiter und zeigt den Status ehrlich an (Kap. 38: Adapter statt Versprechen).
// Drei Umgebungen: Claude (Artifact), eigene Webseite (standalone) und iOS-App (standalone + native(), siehe native.js).
import { isNative, nativeServer } from './native.js';
/** Läuft STRIVON in der iOS-App (App Store)? */
export const native = () => isNative();

export const cap = { db: null, user: null, sample: null, dictation: null, downloads: null, tts: null, uid: null, resolved: false, server: null };
const listeners = new Set();
export function onCap(fn) { listeners.add(fn); return () => listeners.delete(fn); }

function use(name, ms) {
  if (!window.claude?.use) return Promise.resolve(null);
  return Promise.race([
    window.claude.use(name).catch(() => null),
    new Promise(r => setTimeout(() => r(null), ms))
  ]);
}

/** Lädt Fähigkeiten im Hintergrund; Boot wartet nicht darauf. */
export async function initCapabilities() {
  if (standalone()) return initServer();
  const [user, db] = await Promise.all([use('user', 20000), use('db', 20000)]);
  cap.user = user; cap.db = db;
  if (user) { try { cap.uid = await Promise.race([user.id(), new Promise(r => setTimeout(() => r(null), 10000))]); } catch { cap.uid = null; } }
  if (!cap.uid) cap.db = null; // ohne Identität keine private Ablage
  cap.resolved = true;
  listeners.forEach(f => { try { f('core'); } catch (e) { console.error(e); } });
  // Nicht-kritische Fähigkeiten parallel
  const [sample, dictation, downloads, tts] = await Promise.all([use('sample', 20000), use('dictation', 20000), use('downloads', 20000), use('tts', 20000)]);
  Object.assign(cap, { sample, dictation, downloads, tts });
  listeners.forEach(f => { try { f('extra'); } catch (e) { console.error(e); } });
  return cap;
}

// ---------- Eigene Webseite: Konto, Sync und KI über den STRIVON-Server (/konto/*) ----------
// cap.server = {verfuegbar, providers{google,apple,email}, ki, push, community, health_import, user} – ohne Server alles false.
let serverInit = null;
async function initServer() {
  const S = await import('./server.js');
  if (!serverInit) { serverInit = true; S.onAbmeldung(() => { if (cap.uid) { Object.assign(cap, { db: null, uid: null, user: null, sample: null }); if (cap.server) cap.server.user = null; listeners.forEach(f => { try { f('core'); } catch (e) { console.error(e); } }); } }); }
  const f = await S.faehigkeiten();
  Object.assign(cap, { server: f.status, db: f.db, uid: f.uid, user: f.user, sample: f.sample, resolved: true });
  // Diktat über die Spracherkennung des Browsers (Safari/Chrome), gleiche Form wie in Claude
  if (!cap.dictation) { try { (await import('./dictation.js')).initWebDictation(); } catch { /* ohne Diktat weiter */ } }
  listeners.forEach(fn => { try { fn('core'); } catch (e) { console.error(e); } });
  listeners.forEach(fn => { try { fn('extra'); } catch (e) { console.error(e); } });
  return cap;
}
/** Nach Anmelden/Abmelden: Fähigkeiten neu laden (nur eigene Webseite). */
export function refreshAccount() { return standalone() ? initServer() : Promise.resolve(cap); }
/** Kann dieses Gerät Push-Nachrichten bekommen? App: Apple Push (APNs) auf dem Server eingerichtet; Web: Web-Push (VAPID). */
export function pushAvailable() { const p = cap.server?.push; return isNative() ? !!p?.apns : !!p?.vapid_public_key; }
/** Bietet dieser Server Konten an? (mindestens ein Anmeldeweg eingerichtet) */
export function accountsAvailable() { const p = cap.server?.verfuegbar && cap.server.providers; return !!(p && (p.passwort || p.google || p.apple || p.email)); }

/** Datei anbieten: Downloads-Fähigkeit, sonst Kopieren in die Zwischenablage. */
export async function saveFile(filename, data, mime = 'application/json') {
  if (cap.downloads) {
    try { await cap.downloads.save({ filename, data: typeof data === 'string' ? new Blob([data], { type: mime }) : data }); return 'saved'; }
    catch (e) {
      try { await cap.downloads.save({ filename, data }); return 'saved'; } catch { /* weiter zum Fallback */ }
    }
  }
  try { await navigator.clipboard.writeText(typeof data === 'string' ? data : ''); return 'copied'; } catch { return 'failed'; }
}

export async function speak(text) {
  if (!cap.tts) return false;
  try { await cap.tts.speak(text, { language: 'de' }); return true; } catch { return false; }
}

/** Claude fragen. Gibt {text} oder wirft {code,message}. */
export async function askClaude(input, opts = {}) {
  if (!cap.sample) throw { code: 'unavailable', message: 'KI ist in dieser Ansicht nicht verfügbar.' };
  return cap.sample(input, { cache: false, ...opts });
}
export async function askClaudeJSON(input, opts = {}) {
  if (!cap.sample) throw { code: 'unavailable', message: 'KI ist in dieser Ansicht nicht verfügbar.' };
  if (cap.sample.json) return cap.sample.json(input, opts);
  const r = await cap.sample(input, opts);
  const m = r.text.match(/\{[\s\S]*\}|\[[\s\S]*\]/);
  if (!m) throw { code: 'parse', message: 'Antwort war kein JSON.' };
  return JSON.parse(m[0]);
}
export async function sampleLimits() {
  try { return cap.sample?.limits ? await cap.sample.limits() : {}; } catch { return {}; }
}

// ---------- Fremdbibliotheken: CDN (mit Integritätsprüfung, identisch zu npm) bzw. lokale Kopie ----------
const VENDOR = {
  three: { global: 'THREE', cdn: 'https://cdn.jsdelivr.net/npm/three@0.149.0/build/three.min.js', sri: 'sha384-RRHfJ6w1mTlKUBMYT/hvnRiOzEB/vyRV3DrQOseb6oYfvaZSfdd0byS4bHps0k2R', local: './vendor/three.min.js' },
  zxing: { global: 'ZXing', cdn: 'https://cdn.jsdelivr.net/npm/@zxing/library@0.21.3/umd/index.min.js', sri: 'sha384-BzBxP10ZE72aitqj5UMmUsbKFliP/DZqA8Wq+BNNhlIJDGoEd1tpkMYXOg9+n6sB', local: './vendor/zxing.min.js' }
};
const vendorLoads = {};
function addScript(src, integrity) {
  return new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = src; s.async = true;
    if (integrity) { s.integrity = integrity; s.crossOrigin = 'anonymous'; }
    s.onload = () => res(); s.onerror = () => { s.remove(); rej(new Error(src)); };
    document.head.appendChild(s);
  });
}
/** Lädt three.js bzw. ZXing einmalig; wirft, wenn beide Quellen scheitern (Aufrufer zeigt Rückfall). */
export function loadVendor(name) {
  const v = VENDOR[name];
  if (window[v.global]) return Promise.resolve(window[v.global]);
  vendorLoads[name] ||= (async () => {
    // In Claude liegt nur das CDN bereit; auf dem eigenen Server zuerst die mitgelieferte Kopie (CSP: nur 'self').
    const local = () => addScript(new URL(v.local, import.meta.url).href), cdn = () => addScript(v.cdn, v.sri);
    const [first, second] = window.claude?.use ? [cdn, local] : [local, cdn];
    try { await first(); } catch { await second(); }
    if (!window[v.global]) throw new Error(`${name} nicht verfügbar`);
    return window[v.global];
  })().catch(e => { vendorLoads[name] = null; throw e; });
  return vendorLoads[name];
}

// ---------- Betreiberangaben (nur eigene Webseite): legal.json neben index.html, vom Server aus seinen Einstellungen gefüllt ----------
let legalLoad = null;
/** Liefert {operator_name, address, email, phone} oder null. Nichts wird erfunden: fehlt die Datei oder ist sie leer, null. */
export function loadLegal() {
  legalLoad ||= (async () => {
    if (window.claude?.use) return null;
    try {
      // App: legal.json liegt auf dem Server (gleiche Datei wie für die Webseite)
      const src = isNative() ? (nativeServer() ? `${nativeServer()}/legal.json` : null) : new URL('../legal.json', import.meta.url).href;
      if (!src) return null;
      const r = await fetch(src, { cache: 'no-cache', credentials: 'omit' });
      if (!r.ok) return null;
      const d = await r.json();
      const pick = k => (typeof d?.[k] === 'string' ? d[k].trim() : '');
      const out = { operator_name: pick('operator_name'), address: pick('address'), email: pick('email'), phone: pick('phone'), host: pick('host') };
      return out.operator_name || out.address || out.email ? out : null;
    } catch { return null; }
  })();
  return legalLoad;
}
/** true, wenn die App als eigene Webseite läuft (nicht in Claude). */
export const standalone = () => !window.claude?.use;

// ---------- STRIVON Premium (Ernährung, Freunde/Community) ----------
/** Eigene Webseite: laut Server (/konto/status → abo.premium). In Claude gibt es keinen Server: Testversion, alles offen. */
export function premium() { return standalone() ? !!cap.server?.abo?.premium : true; }
/** Testversion in Claude (ohne Server, ohne Codes und Käufe)? */
export function premiumTest() { return !standalone(); }
