// Ein Training nur einmal – egal, woher es kommt (Apple Health, z. B. von Garmin Connect; Strava & Co.; STRIVON).
// Dieselben Regeln wie auf dem Server (services/strivon-api/strivon_api/dedupe.py):
//  · Zeiträume überschneiden sich zu ≥ 50 % des kürzeren – bei deutlich anderer Sportart zu ≥ 80 %, oder
//  · Start ≤ 10 min auseinander und Dauer höchstens 25 % verschieden (verträgliche Sportart);
//  · ohne Dauer zählt nur der Start (≤ 2 min).
// Importierte Trainings, die eine in STRIVON erfasste Einheit überschneiden, hängen an der Einheit („extern“) statt als
// eigene Aktivität im Verlauf zu stehen; überschneiden sie eine eigene Aktivität, ergänzen sie dort nur fehlende Werte.
// Reine Logik ohne DOM (getestet in tests/dedupe.test.mjs); reconcile() bekommt die Ablage übergeben.

const START_ONLY_MS = 120e3, NEAR_START_MS = 600e3, NEAR_DURATION = 0.25, SAME_KIND = 0.5, OTHER_KIND = 0.8, MAX_EXTERN = 5;
const STAT_KEYS = ['kcal', 'avg_hr', 'max_hr', 'elev_gain_m'];
const GROUP = {
  strength: 'kraft', hiit: 'kraft', mobility: 'kraft', yoga: 'kraft',
  run: 'lauf', walk: 'lauf', hike: 'lauf', bike: 'rad', swim: 'schwimmen', row: 'rudern', team: 'team'
};
/** Quellen, die der Server importiert (Apple Health und verbundene Dienste) – alles andere ist in STRIVON entstanden. */
export const IMPORT_SOURCES = new Set(['Apple Health', 'Strava', 'Polar', 'WHOOP', 'Oura', 'Fitbit', 'Withings']);

const t = v => { const x = typeof v === 'string' && v ? Date.parse(v) : NaN; return Number.isFinite(x) ? x : null; };

export const compatible = (a, b) => { const ga = GROUP[a], gb = GROUP[b]; return !ga || !gb || ga === gb; };

/** Stärke des Treffers (0 = verschiedene Trainings). a, b: {start, end|null} in ms. */
export function sameTraining(a, b, sportA, sportB) {
  if (a.end == null || b.end == null) return Math.abs(a.start - b.start) <= START_ONLY_MS ? 1 : 0;
  const d1 = a.end - a.start, d2 = b.end - b.start;
  if (d1 <= 0 || d2 <= 0) return 0;
  const frac = Math.max(0, Math.min(a.end, b.end) - Math.max(a.start, b.start)) / Math.min(d1, d2);
  const same = compatible(sportA, sportB);
  if (frac >= (same ? SAME_KIND : OTHER_KIND)) return frac;
  if (same && Math.abs(a.start - b.start) <= NEAR_START_MS && Math.abs(d1 - d2) <= NEAR_DURATION * Math.max(d1, d2)) return Math.max(frac, 0.5);
  return 0;
}

/** Zeitraum einer Aktivität; null bei von Hand erfassten ohne Uhrzeit (Start „…T12:00:00“). */
export function activitySpan(a) {
  if (!a || (a.source === 'manuell' && typeof a.start === 'string' && a.start.endsWith('T12:00:00'))) return null;
  const s = t(a.start); if (s == null) return null;
  const d = Number(a.duration_sec);
  return { start: s, end: d > 0 ? s + d * 1000 : null };
}
/** Zeitraum einer abgeschlossenen STRIVON-Einheit (Wanduhr von Start bis Ende). */
export function sessionSpan(s) {
  if (!s || s.status !== 'done') return null;
  const a = t(s.started_at), b = t(s.ended_at);
  return a != null && b != null && b > a ? { start: a, end: b } : null;
}

export const isImported = a => !!a && (String(a.id || '').startsWith('hk-') || IMPORT_SOURCES.has(a.source));

/** Kurzfassung einer importierten Aktivität zum Anhängen (wie extern_entry auf dem Server). */
export function externEntry(a) {
  const st = a.stats || {};
  const quelle = a.app || a.source || null;
  const e = {
    id: a.id, quelle, ueber: a.app && a.source && a.source !== a.app ? a.source : null, art: a.title || null, sport: a.sport || null,
    start: a.start || null, dauer_sec: a.duration_sec || null, distanz_m: a.distance_m || null
  };
  for (const k of STAT_KEYS) if (st[k] != null) e[k] = st[k];
  return Object.fromEntries(Object.entries(e).filter(([, v]) => v != null));
}

/** Eintrag an ein Dokument hängen (bei Aktivitäten fehlende Werte ergänzen). → neues Dokument oder null (nichts Neues). */
export function attach(doc, entry, { fill = false } = {}) {
  const ext = (Array.isArray(doc.extern) ? doc.extern : []).filter(e => e && typeof e === 'object');
  const next = { ...doc };
  let changed = false;
  if (!ext.some(e => e.id === entry.id)) { next.extern = [...ext, entry].slice(-MAX_EXTERN); changed = true; }
  if (fill) {
    if (!doc.duration_sec && entry.dauer_sec) { next.duration_sec = entry.dauer_sec; changed = true; }
    if (!doc.distance_m && entry.distanz_m) { next.distance_m = entry.distanz_m; changed = true; }
    const stats = { ...(doc.stats || {}) };
    for (const k of STAT_KEYS) if (stats[k] == null && entry[k] != null) { stats[k] = entry[k]; changed = true; }
    if (Object.keys(stats).length) next.stats = stats;
  }
  return changed ? next : null;
}

/**
 * Doppelte zusammenführen. sessions/activities: Listen; Rückgabe: Liste von Schritten
 * {put: [coll, doc]} bzw. {del: [coll, id]} – importierte Aktivitäten verschwinden in der passenden Einheit bzw.
 * Aktivität. Jede Aktivität wird höchstens einmal verbraucht; eigene STRIVON-Aktivitäten werden nie gelöscht.
 */
export function plan(sessions, activities) {
  const ses = (sessions || []).map(s => ({ doc: s, sp: sessionSpan(s) })).filter(x => x.sp);
  const acts = (activities || []).map(a => ({ doc: a, sp: activitySpan(a) })).filter(x => x.sp)
    .sort((x, y) => x.sp.start - y.sp.start || String(x.doc.id).localeCompare(String(y.doc.id)));
  const steps = [], gone = new Set(), touched = new Map();
  const cur = (coll, doc) => touched.get(`${coll}/${doc.id}`) || doc;
  for (const imp of acts) {
    if (!isImported(imp.doc) || gone.has(imp.doc.id)) continue;
    let best = null;
    if (imp.sp.end != null) for (const s of ses) { // an eine Einheit nur mit bekannter Dauer
      const f = sameTraining(imp.sp, s.sp, imp.doc.sport, s.doc.sport || 'strength');
      if (f && (!best || f > best.f)) best = { f, coll: 'sessions', doc: s.doc };
    }
    if (!best) for (const o of acts) {
      if (o === imp || gone.has(o.doc.id)) continue;
      // eigene Aktivitäten zuerst; unter zwei importierten bleibt die ältere (bzw. die mit Strecke)
      if (isImported(o.doc) && !keepOther(o.doc, imp.doc)) continue;
      const f = sameTraining(imp.sp, o.sp, imp.doc.sport, o.doc.sport);
      const score = f && (isImported(o.doc) ? f : f + 1);
      if (score && (!best || score > best.f)) best = { f: score, coll: 'activities', doc: o.doc };
    }
    if (!best) continue;
    const target = cur(best.coll, best.doc);
    const next = attach(target, externEntry(imp.doc), { fill: best.coll === 'activities' });
    if (next) { touched.set(`${best.coll}/${target.id}`, next); steps.push({ put: [best.coll, next] }); }
    gone.add(imp.doc.id);
    steps.push({ del: ['activities', imp.doc.id] });
  }
  // je Dokument nur den letzten Stand schreiben
  const lastPut = new Map();
  steps.forEach((s, i) => { if (s.put) lastPut.set(`${s.put[0]}/${s.put[1].id}`, i); });
  return steps.filter((s, i) => !s.put || lastPut.get(`${s.put[0]}/${s.put[1].id}`) === i);
}
// Unter zwei importierten Aktivitäten bleibt die mit Strecke/Punkten, sonst die zuerst angelegte.
function keepOther(other, imp) {
  const rich = a => (a.points?.length ? 2 : 0) + (a.distance_m ? 1 : 0);
  if (rich(other) !== rich(imp)) return rich(other) > rich(imp);
  return String(other.created_at || other.start || '') + other.id < String(imp.created_at || imp.start || '') + imp.id;
}

/** Plan ausführen (store: put/del). Gibt die Zahl der zusammengeführten Trainings zurück. */
export function reconcile(store) {
  const steps = plan(store.all('sessions'), store.all('activities'));
  for (const s of steps) {
    if (s.put) store.put(s.put[0], s.put[1]);
    else if (store.get(s.del[0], s.del[1])) store.del(s.del[0], s.del[1]);
  }
  return steps.filter(s => s.del).length;
}

/** Läuft nach jeder Änderung an Einheiten/Aktivitäten (auch nach dem Abgleich mit dem Server), leicht verzögert. */
export function startDedupe(store, { delay = 600 } = {}) {
  let timer = 0, running = false;
  const run = () => {
    timer = 0;
    if (store.status?.loading) { timer = setTimeout(run, delay); return; }
    running = true;
    try { reconcile(store); } catch (e) { console.error(e); } finally { running = false; }
  };
  const off = store.on(c => {
    if (running || !(c === 'activities' || c === 'sessions' || c === '*')) return;
    clearTimeout(timer); timer = setTimeout(run, delay);
  });
  timer = setTimeout(run, delay);
  return () => { clearTimeout(timer); off(); };
}

/** Anzeigezeile für angehängte Aufzeichnungen: „Mit Garmin Connect aufgezeichnet · 412 kcal · Ø 128 Puls“. */
export function externLine(doc, { skip = null } = {}) {
  const ext = (Array.isArray(doc?.extern) ? doc.extern : []).filter(e => e?.quelle && e.quelle !== skip);
  if (!ext.length) return '';
  const names = [...new Set(ext.map(e => e.quelle))];
  const first = ext.find(e => e.kcal != null) || ext[0];
  const bits = [`Mit ${names.join(' und ')} aufgezeichnet`];
  if (first.kcal != null) bits.push(`${Math.round(first.kcal)} kcal`);
  if (first.avg_hr != null) bits.push(`Ø ${Math.round(first.avg_hr)} Puls`);
  return bits.join(' · ');
}

/** Namen der Apps, deren Aufzeichnungen an diesem Dokument hängen (ohne Doppelte). */
export const externNames = doc => [...new Set((Array.isArray(doc?.extern) ? doc.extern : []).map(e => e?.quelle).filter(Boolean))];

/** Quelle einer Aktivität für die Anzeige: „Garmin Connect (über Apple Health)“, sonst die Quelle selbst. */
export function sourceLabel(a, { kurz = false } = {}) {
  if (!a) return '';
  if (!a.app || a.app === a.source) return a.source || '';
  return kurz || !a.source ? a.app : `${a.app} (über ${a.source})`;
}
