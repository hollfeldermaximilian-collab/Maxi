// Freunde-Chats, Einmal-Fotos und Profilbilder: Aufrufe an den STRIVON-Server (/konto/freunde/*) über call() aus
// server.js (gleiche Regeln: Web mit Cookie + X-Strivon-Kopf, App mit Bearer-Sitzung). Fotos gehen als rohe Bilddaten.
import { call } from '../server.js';
import { cap, standalone } from '../platform.js';
import { unreadTotal } from './chat.js';

const enc = encodeURIComponent;
const req = (method, path, { json, body, type, raw = false } = {}) =>
  call(method, `freunde/${path}`, json !== undefined ? json : body, { raw, ...(body !== undefined ? { type } : {}) });

/** Chats gibt es nur mit eigenem STRIVON-Server (Web und App), angemeldet und wenn der Server sie anbietet. */
export const chatVerfuegbar = () => standalone() && !!cap.server?.chat && !!cap.uid;

export const chats = () => req('GET', 'chats');
export const chatNeu = (mitglieder, name, { gruppe = false, bild = null } = {}) =>
  req('POST', 'chats', { json: { mitglieder, ...(name ? { name } : {}), ...(gruppe ? { gruppe: true } : {}), ...(bild ? { bild } : {}) } });
/** Gruppe bearbeiten: nur mitgeschickte Felder ändern sich ({ name } und/oder { bild }). */
export const chatBearbeiten = (id, felder) => req('PATCH', `chats/${enc(id)}`, { json: felder });
export const mitgliederHinzu = (id, mitglieder) => req('POST', `chats/${enc(id)}/mitglieder`, { json: { mitglieder } });
export const mitgliedEntfernen = (id, uid) => req('DELETE', `chats/${enc(id)}/mitglieder/${enc(uid)}`);
export const adminSetzen = (id, user_id, admin = true) => req('POST', `chats/${enc(id)}/admin`, { json: { user_id, admin } });
export const stummSchalten = (id, an) => req('POST', `chats/${enc(id)}/stumm`, { json: { an: !!an } });
/** Reaktion setzen (emoji) oder entfernen (null); Antwort: { reaktionen } dieser Nachricht. */
export const reagieren = (nid, emoji) => req('POST', `nachrichten/${enc(nid)}/reaktion`, { json: { emoji: emoji || null } });
export const chatUmbenennen = (id, name) => req('PATCH', `chats/${enc(id)}`, { json: { name } });
export const chatVerlassen = id => req('POST', `chats/${enc(id)}/verlassen`, { json: {} });
export const gelesen = (id, bis) => req('POST', `chats/${enc(id)}/gelesen`, { json: { bis } });
export const nachrichten = (id, vor = null) => req('GET', `chats/${enc(id)}/nachrichten?n=50${vor ? `&vor=${enc(vor)}` : ''}`);
export const senden = (id, text, antwortAuf = null) => req('POST', `chats/${enc(id)}/nachrichten`, { json: { text, ...(antwortAuf ? { antwort_auf: antwortAuf } : {}) } });
export const nachrichtLoeschen = nid => req('DELETE', `nachrichten/${enc(nid)}`);
export const fotoSenden = (id, blob, dauer) => req('POST', `chats/${enc(id)}/fotos?dauer=${Number(dauer) || 0}`, { body: blob, type: blob.type || 'image/jpeg' });
export const screenshotMelden = fid => req('POST', `fotos/${enc(fid)}/screenshot`, { json: {} });
export const melden = (nachricht_id, grund, bild_base64) => req('POST', 'melden', { json: { nachricht_id, grund, ...(bild_base64 ? { bild_base64 } : {}) } });
export const profilbildSetzen = blob => req('PUT', 'profilbild', { body: blob, type: blob.type || 'image/jpeg' });
export const profilbildLoeschen = () => req('DELETE', 'profilbild');

/** Einmal-Foto öffnen: Der Server gibt die Bytes genau einmal heraus und löscht sie danach. */
export async function fotoOeffnen(fid) {
  const res = await req('POST', `fotos/${enc(fid)}/oeffnen`, { raw: true });
  const dauer = Number(res.headers.get('x-dauer'));
  return { bytes: new Uint8Array(await res.arrayBuffer()), type: (res.headers.get('content-type') || 'image/jpeg').split(';')[0], ...(Number.isFinite(dauer) && res.headers.get('x-dauer') !== null ? { dauer } : {}) };
}
/** Profilbild als Blob (null, wenn keins da ist). */
export async function profilbild(uid, v) {
  try { return await (await req('GET', `profilbild/${enc(uid)}?v=${enc(v)}`, { raw: true })).blob(); }
  catch (e) { if (e?.status === 404) return null; throw e; }
}

// ------------------------------------------------------------------ Ungelesen-Zähler (Reiter „Chats“, Punkt in der Leiste)
let unread = 0, lastCheck = 0, watching = false;
const listeners = new Set();
export const ungelesen = () => unread;
export function onUngelesen(fn) { listeners.add(fn); return () => listeners.delete(fn); }
function paint() {
  for (const a of document.querySelectorAll('#nav a[data-r=community]')) a.classList.toggle('has-dot', unread > 0);
}
export function setUngelesen(n) {
  if (n === unread) { paint(); return; }
  unread = n; paint();
  listeners.forEach(f => { try { f(n); } catch (e) { console.error(e); } });
}
/** Stand vom Server holen (höchstens alle 20 s, nur sichtbar). */
export async function pruefeUngelesen(force = false) {
  if (!chatVerfuegbar() || document.hidden) { if (!chatVerfuegbar()) setUngelesen(0); return; }
  if (!force && Date.now() - lastCheck < 20000) return;
  lastCheck = Date.now();
  try { setUngelesen(unreadTotal((await chats()).chats)); } catch { /* nächster Versuch */ }
}
/** Einmal beim Start: bei Ansichtswechsel, Rückkehr in die App und jede Minute (nur solange sichtbar) prüfen. */
export function initChatBadge() {
  if (watching) return; watching = true;
  addEventListener('hashchange', () => pruefeUngelesen());
  document.addEventListener('visibilitychange', () => { if (!document.hidden) pruefeUngelesen(true); });
  document.addEventListener('athvx:cap', () => pruefeUngelesen(true));
  setInterval(() => pruefeUngelesen(), 60000);
  pruefeUngelesen(true);
}
