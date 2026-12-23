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

// ------------------------------------------------------------------ Gruppen, Reaktionen, Antworten
// Feste Auswahl, gleich wie auf dem Server (chat.py): Reaktionen und Gruppenbild (Symbol + Farbe, kein Upload).
export const REAKTIONEN = ['👍', '❤️', '😂', '🔥', '💪', '😮'];
export const DAUMEN = REAKTIONEN[0]; // Doppeltippen
export const GRUPPEN_EMOJI = ['🏃', '🚴', '🏊', '⚽', '🏀', '🎾', '🧘', '🔥', '💪', '🎯', '🏆', '⚡', '🌟', '🥇', '🍀', '🎉'];
export const GRUPPEN_FARBEN = [['gruen', 'Grün'], ['blau', 'Blau'], ['violett', 'Violett'], ['rot', 'Rot'], ['orange', 'Orange'], ['gelb', 'Gelb'], ['grau', 'Grau']];
export const MAX_MITGLIEDER = 20;

/** Gültiges Gruppenbild oder null (nur Werte aus der festen Auswahl). */
export function gruppenBild(b) {
  return b && GRUPPEN_EMOJI.includes(b.emoji) && GRUPPEN_FARBEN.some(([k]) => k === b.farbe) ? { emoji: b.emoji, farbe: b.farbe } : null;
}
/** Avatar einer Gruppe: Symbol auf Farbe, sonst das Gruppen-Symbol. Nur Werte aus der Auswahl landen im HTML. */
export function gruppenAvatarHTML(b, cls = '', fallback = '') {
  const g = gruppenBild(b);
  return g ? `<span class="avatar grp grp-${g.farbe}${cls ? ` ${cls}` : ''}" aria-hidden="true"><span class="grp-emoji">${g.emoji}</span></span>`
    : `<span class="avatar grp${cls ? ` ${cls}` : ''}" aria-hidden="true">${fallback}</span>`;
}
/** Zufälliges Startbild für eine neue Gruppe (zur Vorauswahl). */
export function zufallsBild(rnd = Math.random) {
  return { emoji: GRUPPEN_EMOJI[Math.floor(rnd() * GRUPPEN_EMOJI.length)], farbe: GRUPPEN_FARBEN[Math.floor(rnd() * GRUPPEN_FARBEN.length)][0] };
}
/** Gleiches Emoji mit oder ohne Variationszeichen (❤ / ❤️). */
const ohneVS = e => String(e || '').replace(/\uFE0F/g, '');
export const gleicheReaktion = (a, b) => ohneVS(a) === ohneVS(b);
/** Eigene Reaktion auf eine Nachricht (oder null). */
export function meineReaktion(rx, me) {
  for (const [e, us] of Object.entries(rx || {})) if ((us || []).includes(me)) return e;
  return null;
}
/** Neue eigene Reaktion beim Tippen: dieselbe nochmal = entfernen (null), sonst diese. */
export function reaktionUmschalten(rx, me, emoji) {
  const cur = meineReaktion(rx, me);
  return cur && gleicheReaktion(cur, emoji) ? null : emoji;
}
/** Reaktionen lokal anwenden (sofort sichtbar, bis der Server antwortet). */
export function reaktionAnwenden(rx, me, emoji) {
  const out = {};
  for (const [e, us] of Object.entries(rx || {})) { const r = (us || []).filter(u => u !== me); if (r.length) out[e] = r; }
  if (emoji) { const k = REAKTIONEN.find(e => gleicheReaktion(e, emoji)) || emoji; out[k] = [...(out[k] || []), me]; }
  return out;
}
/** Für die Anzeige unter der Blase: [{ emoji, n, mine }] in der Reihenfolge der Auswahl, dann übrige. */
export function reaktionChips(rx, me) {
  const keys = Object.keys(rx || {}).filter(k => (rx[k] || []).length);
  const order = k => { const i = REAKTIONEN.findIndex(e => gleicheReaktion(e, k)); return i < 0 ? 99 : i; };
  return keys.sort((a, b) => order(a) - order(b)).map(emoji => ({ emoji, n: rx[emoji].length, mine: rx[emoji].includes(me) }));
}
/** Kurztext für ein Zitat (Antwort): wer und was. */
export function zitatText(antwort, me, nameOf) {
  if (!antwort) return null;
  if (!antwort.von) return { wer: '', text: antwort.vorschau || 'Nachricht nicht verfügbar' };
  return { wer: antwort.von === me ? 'Du' : nameOf(antwort.von), text: antwort.vorschau || '' };
}
/** Freunde für einen Chat/eine Gruppe filtern (Suchfeld über der Liste): Name oder @Name, ohne Akzente. */
export function freundeFiltern(ids, q, nameOf, handleOf = () => '') {
  const n = s => String(s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const t = n(q).replace(/^@/, '');
  if (!t) return ids;
  return ids.filter(id => n(nameOf(id)).split(/\s+/).some(w => w.startsWith(t)) || n(nameOf(id)).includes(t) || n(handleOf(id)).startsWith(t));
}

/** Chats, deren ungeöffnete Einmal-Fotos beim nächsten Öffnen zuerst gezeigt werden (Chatliste → Chat). */
export const fotosZuerst = new Set();
