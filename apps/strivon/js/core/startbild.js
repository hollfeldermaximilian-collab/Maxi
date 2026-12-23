// Hintergrundbild der Startseite: privat auf diesem Gerät (IndexedDB), nie hochgeladen.
// Das Bild wird vor dem Speichern verkleinert (längste Seite ≤ 1600 px) und neu kodiert (WebP, sonst JPEG) –
// dabei fallen auch Metadaten wie Ort und Kamera (EXIF) weg. Rein rechnerisch getestet: bildMass, bgEinstellungen.

export const BG_MAX = 1600;
export const BG_STANDARD = Object.freeze({ x: 50, y: 50, zoom: 1, dim: 0.35, blur: 0 });

/** Zielgröße beim Verkleinern (Seitenverhältnis bleibt, nie vergrößern). */
export function bildMass(w, h, max = BG_MAX) {
  w = Math.max(1, Math.round(w) || 1); h = Math.max(1, Math.round(h) || 1);
  const f = Math.min(1, max / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * f)), h: Math.max(1, Math.round(h * f)) };
}

/** Einstellungen begrenzen: Ausschnitt 0–100 %, Zoom 1–3, Abdunkeln 0,15–0,85 (Lesbarkeit), Unschärfe 0–24 px. */
export function bgEinstellungen(e = {}) {
  const n = (v, a, b, d) => { const x = Number(v); return Number.isFinite(x) ? Math.max(a, Math.min(b, x)) : d; };
  return { x: n(e.x, 0, 100, 50), y: n(e.y, 0, 100, 50), zoom: n(e.zoom, 1, 3, 1), dim: n(e.dim, 0.15, 0.85, BG_STANDARD.dim), blur: n(e.blur, 0, 24, 0) };
}

const DB = { p: null };
function db() {
  if (DB.p) return DB.p;
  DB.p = new Promise((res, rej) => {
    try {
      const r = indexedDB.open('strivon-start', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('bg', { keyPath: 'id' });
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    } catch (e) { rej(e); }
  });
  DB.p.catch(() => { DB.p = null; });
  return DB.p;
}
const tx = async (mode, fn) => { const d = await db(); return new Promise((res, rej) => { const t = d.transaction('bg', mode); const q = fn(t.objectStore('bg')); t.oncomplete = () => res(q?.result); t.onerror = () => rej(t.error); }); };

export const bgLesen = scope => tx('readonly', s => s.get(String(scope || 'local'))).catch(() => null);
export const bgSpeichern = (scope, rec) => tx('readwrite', s => s.put({ ...rec, id: String(scope || 'local'), updated_at: new Date().toISOString() }));
export const bgLoeschen = scope => tx('readwrite', s => s.delete(String(scope || 'local'))).catch(() => null);
/** Beim Abmelden: alle Hintergründe dieses Geräts entfernen. */
export const bgAlleLoeschen = () => tx('readwrite', s => s.clear()).catch(() => null);

/** Datei → verkleinertes Bild { blob, w, h, type }. Wirft bei Nicht-Bildern. */
export async function bildVerkleinern(file, max = BG_MAX) {
  if (!file || !/^image\//.test(file.type || 'image/')) throw new Error('Bitte ein Bild wählen.');
  let src, w, h;
  try {
    src = await createImageBitmap(file, { imageOrientation: 'from-image' });
    w = src.width; h = src.height;
  } catch {
    const url = URL.createObjectURL(file);
    try {
      src = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Das Bild lässt sich nicht öffnen.')); i.src = url; });
      w = src.naturalWidth; h = src.naturalHeight;
    } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
  }
  const z = bildMass(w, h, max);
  const c = document.createElement('canvas');
  c.width = z.w; c.height = z.h;
  const g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.drawImage(src, 0, 0, z.w, z.h);
  src.close?.();
  const enc = (type, q) => new Promise(res => c.toBlob(b => res(b), type, q));
  let blob = await enc('image/webp', 0.82);
  if (!blob || blob.type !== 'image/webp') blob = await enc('image/jpeg', 0.84); // Safari kann kein WebP kodieren
  if (!blob) throw new Error('Das Bild konnte nicht gespeichert werden.');
  return { blob, w: z.w, h: z.h, type: blob.type };
}
