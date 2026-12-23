// Dünner Client für den eigenen STRIVON-Server (Dienst strivon-api, alle Endpunkte unter /konto/*).
// Keine Oberfläche: Die App entscheidet, was sie zeigt. Fehler werden als {code, message, status, …} geworfen
// (gleiches Vokabular wie die KI-Fähigkeit in Claude: session_expired, rate_limited, unavailable, cancelled …).
// Nur fetch mit credentials:'same-origin'; ändernde Anfragen tragen den Header X-Strivon: 1 (CSRF-Schutz, der
// Server prüft zusätzlich Origin). Der Server liegt immer an der Wurzel der Domain (/konto/), auch wenn die App
// unter /strivon/ läuft; die IP-Vorschau (nur http) hat keine Konten.

import { isNative, apiBase, sitzung, clientId, apnsToken, apnsTokenBekannt, pushErlaubnis, apnsSandbox, appleAnmelden as nativeAppleAnmelden, webAnmelden as nativeWebAnmelden, zufall } from './native.js';

// Web: relativ (/konto/). iOS-App: absolute Server-Adresse, Sitzung als Bearer-Token aus dem Schlüsselbund (native.js),
// keine Cookies (credentials: 'omit'); jede Anfrage trägt X-Strivon: 1 und X-Strivon-Client: ios/<Version>.
const base = () => apiBase();
const CSRF = { 'X-Strivon': '1' };
const POLL_MS = 20000;
const PRIVATE = /^data\/users\/([^/]+)\/lists\/([^/]+)(?:\/([^/]+))?$/;

let me = null; // {id, email, name, anbieter, moderator} der angemeldeten Person (aus status())
const authListeners = new Set();

/** Wird aufgerufen, wenn der Server die Sitzung nicht (mehr) kennt (401). */
export function onAbmeldung(fn) { authListeners.add(fn); return () => authListeners.delete(fn); }

function err(code, message, extra = {}) { return { code, message, ...extra }; }
/** Offline (Gerät ohne Netz): Server-Funktionen sagen das ehrlich; Einträge landen in der Warteschlange des Stores. */
export const OFFLINE_TEXT = 'Du bist offline – dafür braucht STRIVON Internet. Deine Einträge bleiben auf dem Gerät und werden abgeglichen, sobald du wieder online bist.';
const offline = () => typeof navigator !== 'undefined' && navigator.onLine === false;

/** Anfrage an den eigenen Server. body: JSON-Objekt – oder rohe Daten (Blob/Bytes) mit `type` (z. B. image/jpeg). */
export async function call(method, path, body, { signal, raw = false, type, headers = null } = {}) {
  const native = isNative();
  const opts = { method, credentials: native ? 'omit' : 'same-origin', cache: 'no-store', headers: { Accept: 'application/json', ...(headers || {}) }, signal };
  if (native) {
    Object.assign(opts.headers, CSRF, { 'X-Strivon-Client': clientId() });
    const token = await sitzung.get();
    if (token) opts.headers.Authorization = `Bearer ${token}`;
  } else if (method !== 'GET' && method !== 'HEAD') Object.assign(opts.headers, CSRF);
  if (body !== undefined) { opts.headers['Content-Type'] = type || 'application/json'; opts.body = type ? body : JSON.stringify(body); }
  let res;
  if (offline()) throw err('offline', OFFLINE_TEXT); // ehrlich und sofort statt Zeitüberschreitung
  try { res = await fetch(base() + path, opts); }
  catch (e) {
    if (e?.name === 'AbortError') throw err('cancelled', 'Abgebrochen.');
    if (offline()) throw err('offline', OFFLINE_TEXT);
    throw err('network', 'Server nicht erreichbar – bitte Internetverbindung prüfen.');
  }
  if (raw && res.ok) return res;
  if (res.status === 204) return {};
  const ctype = res.headers.get('content-type') || '';
  let data = null;
  if (ctype.includes('application/json')) { try { data = await res.json(); } catch { data = null; } }
  if (res.ok && data !== null) {
    // App: Anmelde-Antworten enthalten die Sitzung (Bearer) – sicher im Schlüsselbund ablegen
    if (native && typeof data.sitzung === 'string' && data.sitzung) { await sitzung.set(data.sitzung); delete data.sitzung; }
    return data;
  }
  if (res.status === 401 && data?.code !== 'code_ungueltig') { // falscher Testcode ist keine abgelaufene Sitzung
    me = null;
    if (native) await sitzung.clear();
    authListeners.forEach(f => { try { f(); } catch (e) { console.error(e); } });
  }
  if (data && data.code) throw { ...data, status: res.status };
  if (res.ok) throw err('server', 'Unerwartete Antwort vom Server.', { status: res.status });
  if (res.status === 404 || res.status === 405 || res.status === 502 || res.status === 503) throw err('unavailable', 'Konten sind auf diesem Server nicht eingerichtet.', { status: res.status });
  throw err('server', `Serverfehler (HTTP ${res.status}).`, { status: res.status });
}
const enc = encodeURIComponent;

// ------------------------------------------------------------------ Status & Anmeldung
const OFF = { verfuegbar: false, providers: { google: false, apple: false, email: false, passwort: false, code: false }, passwort_reset: false, ki: false, push: { vapid_public_key: null }, community: false, health_import: false, user: null };

/** Was der Server kann und wer angemeldet ist. Ohne Server (Vorschau, offline) → alles false, wirft nie. */
export async function status() {
  try {
    const s = await call('GET', 'status');
    me = s.user || null;
    if (isNative() && s.verfuegbar && !me) await sitzung.clear(); // abgelaufene Sitzung nicht weiter mitschicken
    return { ...OFF, ...s };
  } catch (e) { return { ...OFF, fehler: e.code || 'network' }; }
}
export function angemeldet() { return me; }

/** Weiterleitung zu Google bzw. Apple; zurück kommt die Web-App auf #konto=angemeldet oder #konto=fehler-<code>.
 *  `zurueck` = Pfad der Web-App ("/" oder "/strivon/" auf der Finanz-Seite); der Server lässt nur diese beiden zu. */
export function anmelden(provider) {
  if (provider !== 'google' && provider !== 'apple') throw err('eingabe', 'Unbekannter Anmeldeweg.');
  const pfad = location.pathname.replace(/index\.html$/, '') || '/';
  location.assign(`${base()}anmelden/${provider}?zurueck=${enc(pfad)}`);
}
/** iOS-App: „Mit Apple anmelden“ nativ → {ok, user, neu}; die Sitzung landet im Schlüsselbund.
 *  Fehler: abgebrochen, unavailable, apple_token, … */
export async function appleNativ() {
  const nonce = zufall(32);
  const a = await nativeAppleAnmelden(nonce);
  if (!a?.identity_token) throw err('anbieter', 'Apple hat die Anmeldung nicht bestätigt.');
  const name = String(a.name || '').trim().slice(0, 60) || undefined;
  const r = await call('POST', 'anmelden/apple/nativ', { identity_token: a.identity_token, nonce, ...(name ? { name } : {}) });
  await status();
  return { ...r, name: name || '' };
}
/** iOS-App: Anmeldung über den Browser (Google) mit Rückkehr per strivon://anmeldung?code=… → {ok, user}. */
export async function webNativ(provider) {
  if (provider !== 'google' && provider !== 'apple') throw err('eingabe', 'Unbekannter Anmeldeweg.');
  const r = await nativeWebAnmelden(`${base()}anmelden/${provider}?nativ=1`);
  const back = anmeldeRueckruf(r?.url);
  if (!back.code) throw err(back.fehler || 'anbieter', back.fehler === 'abgebrochen' ? 'Anmeldung abgebrochen.' : 'Der Anbieter hat die Anmeldung nicht bestätigt.');
  const out = await call('POST', 'anmelden/nativ', { code: back.code });
  await status();
  return out;
}
/** strivon://anmeldung?code=… bzw. ?fehler=… lesen (rein, getestet). */
export function anmeldeRueckruf(url) {
  try {
    const u = new URL(String(url || ''));
    if (u.protocol !== 'strivon:') return { fehler: 'anbieter' };
    const code = u.searchParams.get('code'), fehler = u.searchParams.get('fehler');
    if (code && /^[A-Za-z0-9_-]{8,200}$/.test(code)) return { code };
    return { fehler: (fehler || 'anbieter').replace(/[^a-z_-]/gi, '').slice(0, 40) || 'anbieter' };
  } catch { return { fehler: 'anbieter' }; }
}
/** Ergebnis aus der Adresse lesen (und entfernen): {ok:true} | {ok:false, code} | null. */
export function anmeldeErgebnis() {
  const m = /(?:^#|&)konto=([a-z-]+)/.exec(location.hash);
  if (!m) return null;
  history.replaceState(null, '', location.pathname + location.search);
  return m[1] === 'angemeldet' ? { ok: true } : { ok: false, code: m[1].replace(/^fehler-/, '') };
}
/** E-Mail-Code anfordern → {ok, gueltig_min}. Fehler: email, rate_limited, mail, unavailable. */
export function emailStart(email) { return call('POST', 'email/start', { email }); }
/** Code prüfen → {ok}; danach ist die Sitzung gesetzt. Fehler: falscher_code (rest), zu_viele_versuche, abgelaufen. */
export async function emailPruefen(email, code) { const r = await call('POST', 'email/pruefen', { email, code: String(code).replace(/\s+/g, '') }); await status(); return r; }
/** Konto mit E-Mail + Passwort erstellen → {ok}; danach ist die Sitzung gesetzt. Fehler: email, passwort_schwach, email_vergeben, rate_limited. */
export async function registrieren(email, passwort, name = '') { const r = await call('POST', 'registrieren', { email: String(email).trim(), passwort, name: String(name || '').trim() || undefined }); await status(); return r; }
/** Anmelden mit E-Mail + Passwort → {ok}. Fehler: falsche_daten, zu_viele_versuche, rate_limited. */
export async function passwortAnmelden(email, passwort) { const r = await call('POST', 'passwort/anmelden', { email: String(email).trim(), passwort }); await status(); return r; }
/** Testkonto: mit einem Zugangscode anmelden (erstes Mal legt der Server das Konto an) → {ok, user, neu}.
 *  Fehler: code_ungueltig, code_gesperrt, rate_limited. Normalisiert wie der Server: Großbuchstaben, nur A–Z und 0–9. */
export async function codeAnmelden(code) { const r = await call('POST', 'code/anmelden', { code: normCode(code) }); await status(); return r; }
export const normCode = c => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
/** Code zum Zurücksetzen per E-Mail anfordern (nur mit Postfach auf dem Server). */
export function passwortVergessen(email) { return call('POST', 'passwort/vergessen', { email: String(email).trim() }); }
export async function passwortZuruecksetzen(email, code, neu) { const r = await call('POST', 'passwort/zuruecksetzen', { email: String(email).trim(), code: String(code).replace(/\s+/g, ''), neu }); await status(); return r; }
export async function abmelden(ueberall = false) {
  try { const r = await call('POST', 'abmelden', { ueberall }); me = null; feed.stop(); return r; }
  finally { if (isNative()) await sitzung.clear(); }
}
/** Konto mit allen Daten auf dem Server löschen (endgültig). */
export async function kontoLoeschen() {
  const r = await call('DELETE', '', { bestaetigt: true }); me = null; feed.stop();
  if (isNative()) await sitzung.clear();
  return r;
}
/** Alle Server-Daten als JSON-Objekt (strivon-export-v1). */
export async function exportieren() { const res = await call('GET', 'export', undefined, { raw: true }); return res.json(); }
/** Freunde per Name finden → {treffer: [{id, name, handle, avatar_v, mitglied, status: neu|angefragt|anfrage}]}.
 *  POST, damit der Name nicht in Server-Protokollen steht. Fehler: zu_kurz, rate_limited. */
export function freundeSuchen(q, { signal } = {}) { return call('POST', 'freunde/suche', { q: String(q || '').slice(0, 100) }, { signal }); }
/** Offene Freundschaftsanfragen an mich (auch vor dem Community-Beitritt) → {anzahl, namen}. */
export function freundeAnfragen() { return call('GET', 'freunde/anfragen'); }
/** „Vielleicht kennst du“ → {vorschlaege: [{id, name, handle, avatar_v, status, grund: freunde|gruppe|challenge|neu,
 *  gemeinsam?, gemeinsam_namen?}]}. */
export function freundeVorschlaege() { return call('GET', 'freunde/vorschlaege'); }
/** Community-Profil: 'auto' (anlegen/angleichen, nicht nach Verlassen), 'beitreten' (ausdrücklich), 'verlassen'. */
export function communityProfil(aktion = 'auto') { return call('POST', 'freunde/profil', { aktion }); }
/** Benutzername beim Tippen prüfen: {name, gueltig, frei, eigener, fehler, vorschlag}. */
export function benutzernamePruefen(name, { signal } = {}) { return call('POST', 'benutzername/pruefen', { name: String(name || '').slice(0, 60) }, { signal }); }
/** Spitzname prüfen (Länge, Wortfilter) – gespeichert wird er nur privat in meta/spitznamen. */
export function spitznamePruefen(name) { return call('POST', 'freunde/spitzname/pruefen', { name: String(name || '').slice(0, 200) }); }
/** In der Freunde-Suche auffindbar sein (Standard an). */
export async function benutzernameSetzen(name) { const r = await call('POST', 'benutzername', { name: String(name || '').trim().slice(0, 40) }); if (me && r?.benutzername) me = { ...me, benutzername: r.benutzername }; return r; }
export async function auffindbarSetzen(an) { const r = await call('POST', 'freunde/auffindbar', { an: !!an }); if (me) me = { ...me, auffindbar: !!an }; return r; }

// ------------------------------------------------------------------ Datenablage (Firestore-ähnlich, für store.js und community.js)
function snapshot(list, removed = []) {
  const docs = list.map(x => ({ id: x.id, exists: true, data: () => x.data }));
  return {
    docs, size: docs.length, empty: docs.length === 0, metadata: { fromCache: false }, removed,
    docChanges: () => [...docs.map(d => ({ type: 'modified', doc: d })), ...removed.map(id => ({ type: 'removed', doc: { id, exists: false, data: () => undefined } }))]
  };
}
function parse(path) {
  const p = String(path).replace(/^\/+|\/+$/g, '');
  const m = PRIVATE.exec(p);
  if (m) {
    if (me && m[1] !== me.id) throw err('permission_denied', 'Fremde Daten sind nicht zugänglich.');
    return { privat: true, coll: m[2], id: m[3] ? decodeURIComponent(m[3]) : null };
  }
  const parts = p.split('/');
  if (parts.length > 2 || !parts[0]) throw err('eingabe', `Unbekannter Pfad: ${p}`);
  return { privat: false, coll: parts[0], id: parts[1] ? decodeURIComponent(parts[1]) : null };
}
const url = t => (t.privat ? `daten/${enc(t.coll)}` : `gemeinsam/${enc(t.coll)}`) + (t.id != null ? `/${enc(t.id)}` : '');

// Änderungs-Feed der privaten Sammlungen: ein Abruf für alle, nur solange die Seite sichtbar ist.
const feed = {
  cursor: null, timer: null, running: false, listeners: new Map(), bound: false,
  seen(seq) { if (typeof seq === 'number') this.cursor = this.cursor == null ? seq : Math.min(this.cursor, seq); },
  add(coll, cb) {
    if (!this.listeners.has(coll)) this.listeners.set(coll, new Set());
    this.listeners.get(coll).add(cb);
    this.bind(); this.schedule(1000);
    return () => { this.listeners.get(coll)?.delete(cb); if (![...this.listeners.values()].some(s => s.size)) this.stop(); };
  },
  emit(coll, list, removed) { for (const cb of this.listeners.get(coll) || []) { try { cb(snapshot(list, removed)); } catch (e) { console.error(e); } } },
  bind() {
    if (this.bound || typeof document === 'undefined') return;
    this.bound = true;
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') this.schedule(0); });
    window.addEventListener('online', () => this.schedule(0));
  },
  schedule(ms) { clearTimeout(this.timer); if (this.listeners.size) this.timer = setTimeout(() => this.poll(), ms); },
  stop() { clearTimeout(this.timer); this.timer = null; this.listeners.clear(); this.cursor = null; },
  async poll() {
    if (this.running) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return; // weiter bei visibilitychange
    this.running = true;
    let again = true;
    try {
      if (this.cursor == null) { const r = await call('GET', 'daten/meta'); this.cursor = r.seq; return; }
      let more = true;
      while (more) {
        const r = await call('GET', `daten?seit=${this.cursor}`);
        const by = new Map();
        for (const ch of r.changes) {
          if (!by.has(ch.coll)) by.set(ch.coll, { list: [], removed: [] });
          if (ch.data) by.get(ch.coll).list.push({ id: ch.id, data: ch.data }); else by.get(ch.coll).removed.push(ch.id);
        }
        for (const [coll, x] of by) this.emit(coll, x.list, x.removed);
        this.cursor = r.seq; more = !!r.mehr;
      }
    } catch (e) {
      if (e?.status === 401) again = false; // abgemeldet: kein weiterer Abruf, bis neu abonniert wird
    } finally { this.running = false; if (again) this.schedule(POLL_MS); }
  }
};

// Ungültige oder fremde Pfade: Fehler erst beim Aufruf (abgelehntes Promise), nicht schon bei doc()/collection()
function broken(e) {
  const no = () => Promise.reject(e);
  return { id: null, get: no, set: no, delete: no, onSnapshot(cb, onError) { if (onError) setTimeout(() => onError(e), 0); return () => {}; } };
}
function collectionRef(path) {
  let t;
  try { t = parse(path); if (t.id != null) throw err('eingabe', `Kein Sammlungspfad: ${path}`); } catch (e) { return broken(e); }
  return {
    async get() {
      const r = await call('GET', url(t));
      if (t.privat) feed.seen(r.seq);
      return snapshot(r.docs.map(d => ({ id: d.id ?? d.data?.id ?? d.data?.uid, data: d.data })));
    },
    onSnapshot(cb, onError) {
      if (t.privat) return feed.add(t.coll, cb);
      // Gemeinsame Sammlungen: ganzer Stand alle 30 s, solange sichtbar
      let stop = false, timer = null;
      const tick = async () => {
        if (stop) return;
        if (document.visibilityState !== 'hidden') {
          try { cb(await this.get()); } catch (e) { if (onError) try { onError(e); } catch { /* */ } }
        }
        if (!stop) timer = setTimeout(tick, 30000);
      };
      timer = setTimeout(tick, 0);
      return () => { stop = true; clearTimeout(timer); };
    }
  };
}
function docRef(path) {
  let t;
  try { t = parse(path); if (t.id == null) throw err('eingabe', `Kein Dokumentpfad: ${path}`); } catch (e) { return broken(e); }
  return {
    id: t.id,
    async get() {
      const r = await call('GET', url(t));
      return { id: t.id, exists: !!r.exists, data: () => r.data ?? undefined };
    },
    async set(data) {
      const r = await call('PUT', url(t), data);
      // Der Server hatte einen neueren Stand → nach dem Abschluss dieses Schreibens an die Ablage melden
      if (t.privat && r.behalten === 'server') setTimeout(async () => { try { const g = await call('GET', url(t)); if (g.exists) feed.emit(t.coll, [{ id: t.id, data: g.data }], []); } catch { /* nächster Abruf */ } }, 0);
      return r;
    },
    async delete() { return call('DELETE', url(t)); }
  };
}
/** Ablage im Format von cap.db: collection(path).get()/onSnapshot(), doc(path).get()/set()/delete(). */
export const db = { collection: collectionRef, doc: docRef };

/** Bausteine für platform.js (cap): null, solange niemand angemeldet ist. */
export async function faehigkeiten() {
  const s = await status();
  if (!s.verfuegbar || !s.user) return { status: s, db: null, user: null, uid: null, sample: null };
  return { status: s, db, uid: s.user.id, user: { id: async () => s.user.id, name: s.user.name, email: s.user.email }, sample: s.ki ? sample : null };
}

// ------------------------------------------------------------------ KI (kompatibel zu cap.sample)
const IMG_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const IMG_MAX_EDGE = 1568; // größere Bilder bringen der KI nichts und kosten mehr
const IMG_MAX_BYTES = 5 * 1024 * 1024;

function b64(buf) {
  const bytes = new Uint8Array(buf); let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
async function prepImage(blob) {
  if (!(blob instanceof Blob)) throw err('image_rejected', 'Kein Bild.');
  let bmp = null;
  try { bmp = await createImageBitmap(blob); } catch { bmp = null; }
  const ok = IMG_TYPES.includes(blob.type) && blob.size <= IMG_MAX_BYTES;
  if (!bmp) { if (ok) return { media_type: blob.type, data: b64(await blob.arrayBuffer()) }; throw err('image_rejected', 'Bildformat wird nicht unterstützt.'); }
  const scale = Math.min(1, IMG_MAX_EDGE / Math.max(bmp.width, bmp.height));
  if (ok && scale === 1) { bmp.close?.(); return { media_type: blob.type, data: b64(await blob.arrayBuffer()) }; }
  const w = Math.max(1, Math.round(bmp.width * scale)), h = Math.max(1, Math.round(bmp.height * scale));
  const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
  canvas.getContext('2d').drawImage(bmp, 0, 0, w, h); bmp.close?.();
  const out = await new Promise(r => canvas.toBlob(r, 'image/jpeg', 0.85));
  if (!out) throw err('image_rejected', 'Bild konnte nicht vorbereitet werden.');
  return { media_type: 'image/jpeg', data: b64(await out.arrayBuffer()) };
}
function text(c) {
  if (typeof c === 'string') return c;
  if (Array.isArray(c)) return c.map(x => (typeof x === 'string' ? x : x?.text || '')).filter(Boolean).join('\n');
  return c == null ? '' : JSON.stringify(c);
}
function messages(input) {
  if (typeof input === 'string') return [{ role: 'user', content: input }];
  if (Array.isArray(input)) return input.filter(m => m && (m.role === 'user' || m.role === 'assistant')).map(m => ({ role: m.role, content: text(m.content) })).filter(m => m.content);
  if (input && typeof input === 'object' && input.role) return messages([input]);
  return [{ role: 'user', content: text(input) }];
}
async function ki(input, opts = {}, json = false) {
  if (opts.signal?.aborted) throw err('cancelled', 'Abgebrochen.');
  const bilder = [];
  for (const img of (opts.images || []).slice(0, 4)) bilder.push(await prepImage(img));
  const body = { messages: messages(input), bilder, websuche: !!opts.webSearch, json };
  if (opts.maxTokens) body.max_tokens = opts.maxTokens;
  const r = await call('POST', 'ki', body, { signal: opts.signal });
  return { text: r.text || '', abgeschnitten: !!r.abgeschnitten };
}
function parseJSON(t) {
  const s = String(t || '').replace(/^\s*```(?:json)?\s*/i, '').replace(/\s*```\s*$/, '').trim();
  try { return JSON.parse(s); } catch { /* weiter */ }
  const m = s.match(/\{[\s\S]*\}|\[[\s\S]*\]/);
  if (m) { try { return JSON.parse(m[0]); } catch { /* weiter */ } }
  throw err('invalid_json', 'Antwort war kein gültiges JSON.');
}
/** cap.sample(input, {images:[Blob], webSearch, signal}) → {text}; input = Text oder [{role, content}]. */
export async function sample(input, opts = {}) { return ki(input, opts, false); }
/** cap.sample.json(input, opts) → geparstes JSON (wirft invalid_json). */
sample.json = async (input, opts = {}) => parseJSON((await ki(input, opts, true)).text);
/** cap.sample.limits() → {images, heute, tageslimit, rest_heute, budget_erreicht}. */
sample.limits = async () => { const r = await call('GET', 'ki'); return { images: !!r.bilder && !!r.verfuegbar, ...r }; };

// ------------------------------------------------------------------ Push (tägliche Coach-Nachricht)
function keyBytes(k) {
  const s = atob(k.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (k.length % 4)) % 4));
  return Uint8Array.from(s, c => c.charCodeAt(0));
}
function sameKey(a, b) { if (!a) return false; const x = new Uint8Array(a); return x.length === b.length && x.every((v, i) => v === b[i]); }
async function registration() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    throw err('push_unavailable', 'Dieser Browser kann keine Push-Nachrichten empfangen (iPhone: erst zum Home-Bildschirm hinzufügen, ab iOS 16.4).');
  }
  const reg = await Promise.race([navigator.serviceWorker.ready, new Promise((_, rej) => setTimeout(() => rej(err('push_unavailable', 'Offline-Funktion (Service Worker) ist nicht aktiv.')), 8000))]);
  return reg;
}
// Vermerk für sw.js: dieses Abo gehört STRIVON und bleibt bei Updates bestehen
async function mark(reg, endpoint) {
  const name = `strivon:${new URL(reg.scope).pathname}:laufzeit`, key = new URL('__push-abo', reg.scope).href;
  const c = await caches.open(name);
  if (endpoint) await c.put(key, new Response(JSON.stringify({ endpoint }), { headers: { 'Content-Type': 'application/json' } }));
  else await c.delete(key);
}
// iOS-App: Apple Push (APNs) statt Web-Push – Gerätetoken statt Browser-Abo, gleiche Einstellungen auf dem Server.
/** Eintrag dieses Geräts in GET /konto/push (rein, getestet). */
export function apnsEintrag(r, token) {
  if (!token) return null;
  const list = Array.isArray(r?.abos) ? r.abos : [];
  return (r?.geraet && typeof r.geraet === 'object' ? r.geraet : null)
    || list.find(a => a && (a.apns_token === token || a.endpoint === `apns:${token}` || a.token === token)) || null;
}
async function nativePushStand() {
  const [erlaubnis, token] = await Promise.all([pushErlaubnis(), apnsTokenBekannt()]);
  const r = await call('GET', token ? `push?apns_token=${enc(token)}` : 'push');
  return { erlaubnis, endpoint: null, apns_token: token, server: apnsEintrag(r, token), vapid_public_key: r.vapid_public_key || null, apns: true };
}
async function nativePushAbonnieren({ uhrzeit, zeitzone, aktiv, coach }) {
  const token = await apnsToken({ ask: true });
  return call('POST', 'push', { apns_token: token, sandbox: apnsSandbox(), uhrzeit, zeitzone, aktiv, ...(coach === undefined ? {} : { coach: !!coach }) });
}

/** Abo auf diesem Gerät: {aktiv, endpoint, server:{uhrzeit, zeitzone, aktiv, coach}|null}. */
export async function pushStand() {
  if (isNative()) return nativePushStand();
  const reg = await registration();
  const sub = await reg.pushManager.getSubscription();
  const r = await call('GET', 'push');
  const server = sub ? (r.abos || []).find(a => a.endpoint === sub.endpoint) || null : null;
  return { erlaubnis: Notification.permission, endpoint: sub?.endpoint || null, server, vapid_public_key: r.vapid_public_key };
}
/** Muss aus einem Tipp/Klick heraus aufgerufen werden (Erlaubnis-Dialog). uhrzeit 'HH:MM'. */
/** coach: true/false schaltet die tägliche Coach-Nachricht dieses Geräts; weggelassen bleibt sie, wie sie ist (neu: an).
 *  Erinnerungen (z. B. Nahrungsergänzung) kommen an jedes Gerät mit aktivem Abo – auch mit coach: false. */
export async function pushAbonnieren({ uhrzeit = '12:00', zeitzone = Intl.DateTimeFormat().resolvedOptions().timeZone, aktiv = true, coach } = {}) {
  if (isNative()) return nativePushAbonnieren({ uhrzeit, zeitzone, aktiv, coach });
  const reg = await registration();
  const perm = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
  if (perm !== 'granted') throw err('push_denied', 'Benachrichtigungen sind für STRIVON nicht erlaubt (Einstellungen des Browsers bzw. iPhones).');
  const st = await call('GET', 'push');
  if (!st.vapid_public_key) throw err('unavailable', 'Push ist auf diesem Server nicht eingeschaltet.');
  const key = keyBytes(st.vapid_public_key);
  let sub = await reg.pushManager.getSubscription();
  if (sub && !sameKey(sub.options?.applicationServerKey, key)) { try { await sub.unsubscribe(); } catch { /* */ } sub = null; }
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  await mark(reg, sub.endpoint);
  return call('POST', 'push', { subscription: sub.toJSON(), uhrzeit, zeitzone, aktiv, ...(coach === undefined ? {} : { coach: !!coach }) });
}
/** Abo auf diesem Gerät beenden (Server und Browser). */
export async function pushKuendigen() {
  if (isNative()) { const token = await apnsTokenBekannt(); if (token) await call('DELETE', 'push', { apns_token: token }); return { ok: true }; }
  const reg = await registration();
  const sub = await reg.pushManager.getSubscription();
  if (!sub) return { ok: true };
  try { await call('DELETE', 'push', { endpoint: sub.endpoint }); } finally { await mark(reg, null); try { await sub.unsubscribe(); } catch { /* */ } }
  return { ok: true };
}
/** Testnachricht an dieses Gerät (höchstens 5 pro Stunde). */
export async function pushTest() {
  if (isNative()) {
    const token = await apnsTokenBekannt();
    if (!token) throw err('push_unavailable', 'Auf diesem iPhone sind Mitteilungen für STRIVON noch nicht eingeschaltet.');
    return call('POST', 'push/test', { apns_token: token });
  }
  const reg = await registration();
  const sub = await reg.pushManager.getSubscription();
  if (!sub) throw err('push_unavailable', 'Auf diesem Gerät ist kein Push-Abo aktiv.');
  return call('POST', 'push/test', { endpoint: sub.endpoint });
}

// ------------------------------------------------------------------ Health-Import (iOS-App)
/** iOS-App: Werte aus Apple Health (core/nativehealth.js → healthPayload) mit der Sitzung senden. */
export function healthSenden(payload) { return call('POST', 'health', payload); }

// ------------------------------------------------------------------ Produktsuche (Open Food Facts, über den Server)
/** Barcode → {found, gtin, name, brand, quantity, serving_g, per, kcal, protein, carbs, fat, satfat, sugar, fiber, salt, source, license, url}. */
export function produkt(gtin, { signal } = {}) { return call('GET', `produkt/${enc(String(gtin).replace(/\D/g, ''))}`, undefined, { signal }); }
/** Wetter-Tipp: Vorhersage über den STRIVON-Server (Open-Meteo), Position schon hier auf ~1 km gerundet. */
export function wetter(lat, lon, { signal } = {}) { return call('POST', 'wetter', { lat: Math.round(Number(lat) * 100) / 100, lon: Math.round(Number(lon) * 100) / 100 }, { signal }); }
export function wetterOrte(name, { signal } = {}) { return call('POST', 'wetter/orte', { name: String(name || '').trim().slice(0, 80) }, { signal }); }

// ------------------------------------------------------------------ Verbundene Apps (#verbindungen)
// Strava, Polar, WHOOP, Oura, Fitbit, Withings über deren OAuth; der Server liest, speichert verschlüsselt im Konto.
/** {anbieter: [{id, name, eingerichtet, verbunden, seit, letzter_abruf, fehler, ergebnis, liefert[]}]} */
export function verbindungen({ signal } = {}) { return call('GET', 'verbindungen', undefined, { signal }); }
/**
 * App verbinden (OAuth beim Anbieter).
 * Web: Weiterleitung; zurück kommt die Seite auf #verbindungen/ok-<app> bzw. #verbindungen/fehler-<code>-<app>.
 * iOS-App: ohne Webseite – der Server legt den Vorgang für diese Sitzung an, die App öffnet den Anbieter in
 * ASWebAuthenticationSession, kommt über strivon://verbindung?app=…&state=…&code=… zurück und löst den Code mit
 * derselben Sitzung ein (nur sie kann das). → {ok:true}; Fehler {code: abgebrochen | abgelaufen | sitzung | …}.
 */
export async function verbinden(app) {
  if (!isNative()) { location.assign(`${base()}verbindungen/${enc(app)}/verbinden`); return null; }
  const { url } = await call('POST', `verbindungen/${enc(app)}/nativ`, {});
  const r = await nativeWebAnmelden(url);
  const back = verbindungRueckruf(r?.url, app);
  if (!back.code) throw err(back.fehler, back.fehler === 'abgebrochen' ? 'Verbinden abgebrochen.' : 'Der Anbieter hat die Verbindung nicht bestätigt.');
  return call('POST', `verbindungen/${enc(app)}/nativ/abschliessen`, { state: back.state, code: back.code });
}
/** strivon://verbindung?app=…&state=…&code=… bzw. ?app=…&fehler=… lesen (rein, getestet). */
export function verbindungRueckruf(url, app) {
  try {
    const u = new URL(String(url || ''));
    if (u.protocol !== 'strivon:' || u.host !== 'verbindung' || (app && u.searchParams.get('app') !== app)) return { fehler: 'anbieter' };
    const code = u.searchParams.get('code') || '', state = u.searchParams.get('state') || '';
    if (code && code.length <= 2000 && /^n\.[A-Za-z0-9_-]{8,190}$/.test(state)) return { code, state };
    return { fehler: (u.searchParams.get('fehler') || 'anbieter').replace(/[^a-z-]/g, '').slice(0, 40) || 'anbieter' };
  } catch { return { fehler: 'anbieter' }; }
}
/** Jetzt abrufen → {ok, neu, doppelt, bekannt, tage}. Fehler: getrennt, limit, netz, anbieter, nicht_verbunden. */
export function verbindungAbrufen(app) { return call('POST', `verbindungen/${enc(app)}/abrufen`, {}); }
/** Alle verbundenen Apps abrufen; auto = nur, wenn der letzte Versuch über eine Stunde her ist → {ergebnis{app: {ok, …}}} */
export function verbindungenAbrufen({ auto = false } = {}) { return call('POST', `verbindungen/abrufen${auto ? '?auto=1' : ''}`, {}); }
/** Trennen (Zugriff beim Anbieter beenden, Tokens löschen); loeschen = auch die importierten Daten entfernen. */
export function verbindungTrennen(app, { loeschen = false } = {}) { return call('DELETE', `verbindungen/${enc(app)}${loeschen ? '?loeschen=1' : ''}`); }
