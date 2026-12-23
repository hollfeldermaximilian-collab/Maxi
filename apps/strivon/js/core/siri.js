// Siri-Kurzbefehle (iOS-App, SiriKurzbefehle.swift): Wasser, das Siri ohne geöffnete App eingetragen hat, und
// Aktionen („Training starten“, „Essen fotografieren“, „Barcode scannen“) beim Start bzw. Fortsetzen übernehmen.
// Die reinen Teile (siriAktion, wasserProTag, neueWasser) sind getestet (tests/siri.test.mjs).

const ERLEDIGT_KEY = 'strivon:siri:erledigt';
const MAX_ML = 3000;

/** Aktion aus Siri → { link } für widgetLinkOeffnen bzw. { training: true }; unbekannt → null. */
export function siriAktion(name) {
  switch (String(name || '').toLowerCase()) {
    case 'essen': return { link: 'strivon://oeffnen/kamera?modus=essen' };
    case 'barcode': return { link: 'strivon://oeffnen/kamera?modus=barcode' };
    case 'training': return { link: 'strivon://oeffnen/training', training: true };
    default: return null;
  }
}

/** Gültige Wasser-Einträge der Warteschlange je Tag summieren: [{id, ml, tag}] → { 'YYYY-MM-DD': ml }. */
export function wasserProTag(liste) {
  const out = {};
  for (const e of Array.isArray(liste) ? liste : []) {
    const ml = Math.round(Number(e?.ml));
    const tag = String(e?.tag || '');
    if (!(ml > 0) || ml > MAX_ML || !/^\d{4}-\d{2}-\d{2}$/.test(tag)) continue;
    out[tag] = (out[tag] || 0) + ml;
  }
  return out;
}

/** Nur Einträge, die noch nicht übernommen wurden (ids, die schon in `erledigt` stehen, fallen weg). */
export function neueWasser(liste, erledigt = []) {
  const done = new Set(erledigt);
  return (Array.isArray(liste) ? liste : []).filter(e => e && typeof e.id === 'string' && e.id && !done.has(e.id));
}

function erledigtLesen() { try { return JSON.parse(localStorage.getItem(ERLEDIGT_KEY) || '[]'); } catch { return []; } }
function erledigtMerken(ids) { try { localStorage.setItem(ERLEDIGT_KEY, JSON.stringify([...erledigtLesen(), ...ids].slice(-300))); } catch { /* egal */ } }

let gestartet = false, laeuft = false;

/** In der iOS-App beim Start aufrufen (main.js); im Web passiert nichts. */
export async function startSiri() {
  if (gestartet || typeof window === 'undefined') return;
  gestartet = true;
  const N = await import('../native.js');
  if (!N.isNative() || !(await N.hasPlugin('StrivonSiri'))) return;
  const holen = () => abholen(N).catch(e => console.warn('Siri', e?.message || e));
  N.onNative('StrivonSiri', 'ausstehend', holen);
  document.addEventListener('strivon:resume', holen);
  holen();
}

async function abholen(N) {
  if (laeuft) return;
  laeuft = true;
  try {
    const r = await N.nativeCall('StrivonSiri', 'abholen');
    const offen = neueWasser(r?.wasser, erledigtLesen());
    if (offen.length) {
      const { store } = await import('../store.js');
      for (const [tag, ml] of Object.entries(wasserProTag(offen))) {
        const m = store.get('metrics', tag) || { id: tag, date: tag };
        store.put('metrics', { ...m, water_ml: Math.max(0, Math.min(15000, (m.water_ml || 0) + ml)) });
      }
      const ids = offen.map(e => e.id);
      erledigtMerken(ids);
      try { await N.nativeCall('StrivonSiri', 'bestaetigen', { ids }); } catch { /* bleibt gemerkt, wird nicht doppelt gezählt */ }
      const summe = offen.reduce((s, e) => s + (Number(e.ml) || 0), 0);
      import('../ui.js').then(u => u.toast(`Von Siri übernommen: ${Math.round(summe)} ml Wasser.`, { type: 'ok' })).catch(() => {});
    }
    const a = siriAktion(r?.aktion?.aktion);
    if (a) await ausfuehren(a);
  } finally { laeuft = false; }
}

async function ausfuehren(a) {
  const W = await import('./widgets.js');
  W.widgetLinkOeffnen(a.link);
  if (!a.training) return;
  // Heutiges Plan-Training starten, sobald die App fertig geladen ist
  const bis = Date.now() + 12000;
  const versuch = async () => {
    if (Date.now() > bis) return;
    if (document.getElementById('boot') || !document.querySelector('main')?.childElementCount) { setTimeout(versuch, 250); return; }
    const [{ plannedFor, activeSession }, { localDate }, ui] = await Promise.all([import('../app.js'), import('./util.js'), import('../ui.js')]);
    if (activeSession?.()) { location.hash = 'session'; return; }
    const pf = plannedFor(localDate());
    if (!pf?.day || pf.skipped) { ui.toast('Heute ist kein Training geplant – im Training-Reiter kannst du frei starten.'); return; }
    const T = await import('../views/tools.js');
    T.startDayAtPlace(pf.day.id);
  };
  setTimeout(versuch, 300);
}
