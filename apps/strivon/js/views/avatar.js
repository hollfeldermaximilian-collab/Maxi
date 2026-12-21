// Profilbilder: Anzeige (Initialen, bis das Bild geladen ist) und Auswahl aus der Foto-Mediathek bzw. Kamera.
// Das Bild wird quadratisch aus der Mitte zugeschnitten, auf 512 px verkleinert und als JPEG neu gezeichnet
// (ohne EXIF/Standort). Gespeichert wird es auf dem STRIVON-Server; die Version steht im Community-Profil.
import { icon, esc, openSheet, toast } from '../ui.js';
import { store } from '../store.js';
import { cap } from '../platform.js';
import { chatVerfuegbar, profilbild, profilbildSetzen, profilbildLoeschen } from '../core/chatapi.js';
import { squareCrop, PROFILBILD_PX } from '../core/chat.js';

const initials = n => esc(String(n || '?').trim().split(/\s+/).map(x => x[0]).join('').slice(0, 2).toUpperCase());

/** Rundes Profilbild; ohne Bild (oder bis es geladen ist) die Initialen. */
export function avatarHTML(uid, name, v, cls = '') {
  return `<span class="avatar${cls ? ` ${cls}` : ''}" data-av="${esc(uid)}"${v ? ` data-av-v="${esc(v)}"` : ''} aria-hidden="true">${initials(name)}</span>`;
}

const cache = new Map(); // "uid:v" → Promise<Objekt-URL | null>
/** Profilbilder in einem Bereich nachladen (einmal je Person und Version). */
export function hydrateAvatars(root) {
  if (!root || !chatVerfuegbar()) return;
  for (const s of root.querySelectorAll('[data-av][data-av-v]:not([data-av-done])')) {
    s.dataset.avDone = '1';
    const k = `${s.dataset.av}:${s.dataset.avV}`;
    if (!cache.has(k)) cache.set(k, profilbild(s.dataset.av, s.dataset.avV).then(b => (b ? URL.createObjectURL(b) : null)).catch(() => null));
    cache.get(k).then(u => { if (u && s.isConnected) { s.style.backgroundImage = `url("${u}")`; s.classList.add('has-img'); s.textContent = ''; } });
  }
}

async function squareJpeg(file, size) {
  const src = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => createImageBitmap(file));
  try {
    const { sx, sy, s } = squareCrop(src.width, src.height);
    const c = document.createElement('canvas'); c.width = c.height = Math.min(size, s);
    c.getContext('2d').drawImage(src, sx, sy, s, s, 0, 0, c.width, c.height);
    return await new Promise((res, rej) => c.toBlob(b => (b ? res(b) : rej(new Error('Bild konnte nicht erstellt werden.'))), 'image/jpeg', 0.88));
  } finally { src.close?.(); }
}

/** Version im eigenen Community-Profil eintragen (nur wer beigetreten ist, hat eins). */
async function saveVersion(v) {
  store.setMeta('social', { ...store.meta('social', {}), avatar_v: v || null });
  if (!cap.db || !cap.uid) return;
  const ref = cap.db.doc(`profiles/${cap.uid}`);
  const cur = await ref.get();
  if (!cur.exists) return;
  const next = { ...cur.data(), uid: cap.uid, updated_at: new Date().toISOString() };
  if (v) next.avatar_v = v; else delete next.avatar_v;
  await ref.set(next);
}

/** Auswahl-Blatt: Foto wählen (Mediathek oder Kamera – iOS fragt selbst), Vorschau, Speichern, Entfernen. */
export function profilbildSheet({ onSaved } = {}) {
  const me = store.meta('social', {});
  const sh = openSheet(`<div class="stack av-pick">
      <div class="av-prev">${avatarHTML(cap.uid, me.display_name, me.avatar_v, 'xl')}</div>
      <label class="btn primary">${icon('camera')}Foto wählen<input type="file" accept="image/*" hidden data-av-file></label>
      <button class="btn" data-av-save hidden>${icon('check')}Speichern</button>
      ${me.avatar_v ? '<button class="btn ghost" data-av-del>Profilbild entfernen</button>' : ''}
      <p class="tiny">Wird quadratisch aus der Mitte zugeschnitten, auf ${PROFILBILD_PX} px verkleinert und ohne Standortdaten gespeichert. Sichtbar für angemeldete Mitglieder der Community.</p></div>`, { title: 'Profilbild' });
  hydrateAvatars(sh.el);
  let blob = null, url = null;
  const prev = sh.el.querySelector('.av-prev .avatar'), save = sh.el.querySelector('[data-av-save]');
  const done = async v => { await saveVersion(v); if (url) URL.revokeObjectURL(url); sh.close(); onSaved?.(v); };
  sh.el.querySelector('[data-av-file]').onchange = async e => {
    const f = e.target.files?.[0]; e.target.value = ''; if (!f) return;
    try { blob = await squareJpeg(f, PROFILBILD_PX); } catch { toast('Dieses Bild kann nicht gelesen werden.', { type: 'err' }); return; }
    if (url) URL.revokeObjectURL(url);
    url = URL.createObjectURL(blob);
    prev.style.backgroundImage = `url("${url}")`; prev.classList.add('has-img'); prev.textContent = '';
    save.hidden = false; save.focus();
  };
  save.onclick = async () => {
    if (!blob) return; save.disabled = true;
    try { const r = await profilbildSetzen(blob); await done(String(r.version || Date.now())); toast('Profilbild gespeichert.', { type: 'ok' }); }
    catch (e) { save.disabled = false; toast(e?.message || 'Nicht gespeichert.', { type: 'err' }); }
  };
  const del = sh.el.querySelector('[data-av-del]');
  if (del) del.onclick = async () => {
    del.disabled = true;
    try { await profilbildLoeschen(); await done(null); toast('Profilbild entfernt.', { type: 'ok' }); }
    catch (e) { del.disabled = false; toast(e?.message || 'Nicht entfernt.', { type: 'err' }); }
  };
}
