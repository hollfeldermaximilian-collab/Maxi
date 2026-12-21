// Freunde-Chats & Einmal-Fotos: reine Logik ohne DOM (Status-Texte, Ungelesen, Zeit, Bildmaße, Base64).
// Die Regeln selbst (wer darf schreiben, einmal öffnen, löschen) erzwingt der Server; hier geht es nur um die Anzeige.

/** Anzeigedauer eines Einmal-Fotos in Sekunden (0 = bis zum Schließen). */
export const DAUER = [[3, '3 s'], [5, '5 s'], [10, '10 s'], [0, 'Bis Schließen']];
export const DAUER_STANDARD = 10;
export const MAX_TEXT = 2000;
export const FOTO_MAX_PX = 1600;
export const PROFILBILD_PX = 512;

/** Summe der ungelesenen Nachrichten über alle Chats. */
export function unreadTotal(chats) {
  return (chats || []).reduce((n, c) => n + (Number.isInteger(c?.ungelesen) && c.ungelesen > 0 ? c.ungelesen : 0), 0);
}

/** Titel eines Chats: Gruppenname oder die Namen der anderen Mitglieder. */
export function chatTitle(chat, me, nameOf) {
  if (chat?.art === 'gruppe' && chat.name) return chat.name;
  const others = (chat?.mitglieder || []).filter(u => u !== me);
  return others.length ? others.map(nameOf).join(', ') : 'Nur du';
}

/**
 * Status eines Einmal-Fotos aus Sicht von `me`.
 * Absender: gesendet → angesehen (Gruppe: „von k/n“) · abgelaufen. Empfänger: neu (öffnbar) · angesehen · abgelaufen.
 * Gibt { state, text, offen, screenshot } zurück.
 */
export function fotoStatus(msg, me, mitglieder = []) {
  const f = msg?.foto || {};
  const seen = f.angesehen_von || [], shots = f.screenshot_von || [];
  const shot = msg?.von === me ? shots.length > 0 : shots.includes(me);
  const suffix = shot ? ' · Screenshot' : '';
  if (msg?.von === me) {
    const n = Math.max(1, mitglieder.filter(u => u !== me).length);
    if (!seen.length) return f.status === 'abgelaufen' ? { state: 'abgelaufen', text: `Abgelaufen${suffix}`, offen: false, screenshot: shot } : { state: 'gesendet', text: 'Gesendet', offen: false, screenshot: false };
    const text = n > 1 && seen.length < n ? `Angesehen von ${seen.length}/${n}` : 'Angesehen';
    return { state: 'angesehen', text: text + suffix, offen: false, screenshot: shot };
  }
  if (f.kann_oeffnen && f.status === 'neu') return { state: 'neu', text: 'Einmal-Foto – tippen zum Ansehen', offen: true, screenshot: false };
  if (seen.includes(me)) return { state: 'angesehen', text: `Angesehen${suffix}`, offen: false, screenshot: shot };
  return { state: 'abgelaufen', text: 'Abgelaufen', offen: false, screenshot: false };
}

/** Nachrichten zusammenführen (Abruf neuer/älterer Seiten): nach id eindeutig, nach Zeit sortiert. */
export function mergeMessages(old, neu) {
  const by = new Map();
  for (const m of [...(old || []), ...(neu || [])]) if (m?.id != null) by.set(String(m.id), m);
  return [...by.values()].sort((a, b) => String(a.zeit).localeCompare(String(b.zeit)) || String(a.id).localeCompare(String(b.id), 'en', { numeric: true }));
}

const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
/** Kurze Zeitangabe für Listen: heute „14:05“, gestern „Gestern“, sonst „3. Jan.“ */
export function zeitLabel(iso, now = new Date()) {
  const d = new Date(iso); if (Number.isNaN(+d)) return '';
  if (sameDay(d, now)) return d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  const y = new Date(now); y.setDate(y.getDate() - 1);
  if (sameDay(d, y)) return 'Gestern';
  return d.toLocaleDateString('de-DE', { day: 'numeric', month: 'short' });
}
/** Trenner im Chat: „Heute“, „Gestern“ oder das Datum. */
export function tagLabel(iso, now = new Date()) {
  const d = new Date(iso); if (Number.isNaN(+d)) return '';
  if (sameDay(d, now)) return 'Heute';
  const y = new Date(now); y.setDate(y.getDate() - 1);
  if (sameDay(d, y)) return 'Gestern';
  return d.toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'long', ...(d.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}) });
}

/** Maße nach dem Verkleinern: längste Seite höchstens `max`, nie vergrößern. */
export function fitSize(w, h, max) {
  const s = Math.min(1, max / Math.max(w, h, 1));
  return { w: Math.max(1, Math.round(w * s)), h: Math.max(1, Math.round(h * s)) };
}
/** Quadratischer Ausschnitt aus der Bildmitte. */
export function squareCrop(w, h) {
  const s = Math.min(w, h);
  return { sx: Math.round((w - s) / 2), sy: Math.round((h - s) / 2), s };
}

/** Bytes → Base64 (in Stücken, damit große Bilder den Stapel nicht sprengen). */
export function toBase64(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(out);
}
