// Home-Bildschirm-Widgets der iOS-App (WidgetKit, apps/strivon-ios/ios/App/StrivonWidgets): Die App schreibt einen
// kleinen Datenstand (JSON) in den gemeinsamen App-Group-Speicher auf dem iPhone, die Widgets lesen nur diesen Stand.
// Nichts davon verlässt das Gerät. Werte sind ehrlich: Gegessenes, Wasser und Abgehaktes gelten nur für den Tag des
// Datenstands; für die nächsten 7 Tage kommen Plan, Ziele und geplante Einnahmen mit, damit die Widgets nach
// Mitternacht 0 bzw. den neuen Tag zeigen, auch ohne dass die App geöffnet wurde.
// widgetDaten() und widgetZiel() sind rein (in Node getestet: tests/widgets.test.mjs); nur startWidgets() lädt Store,
// App-Hülle und Apple Health – im Web und in Claude passiert nichts.
import { addDays, startOfWeek } from './util.js';
import { totals, kcalBudget, trainingBurn, noteHealthBurn } from './nutrition.js';
import { totalXP, levelFor, streak } from './xp.js';
import { einnahmenAm } from './erinnerungen.js';
import { sessionDurationSec } from './stats.js';

export const WIDGET_VERSION = 1;
/** Tage nach heute, für die Plan, Ziele und Einnahmen mitgeschickt werden (Zeitplan der Widgets: 7 Mitternächte). */
export const VORSCHAU_TAGE = 7;
const TAG = /^\d{4}-\d{2}-\d{2}$/;
const UHR = /^([01]\d|2[0-3]):[0-5]\d$/;

const kurz = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
/** Positive Zahl gerundet, sonst null (kein Ziel / kein Wert). */
const pos = (v, dec = 0) => { const n = Number(v); if (!Number.isFinite(n) || n <= 0) return null; const f = 10 ** dec; return Math.round(n * f) / f; };
/** Zahl ≥ 0 gerundet (fehlend = 0). */
const null0 = v => { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.round(n) : 0; };
/** Messwert im Bereich, sonst null – nichts wird geschätzt. */
const wert = (v, max) => { if (v == null || v === '') return null; const n = Number(v); return Number.isFinite(n) && n >= 0 && n <= max ? Math.round(n) : null; };

/** Zeitraum der mitgeschickten Tage: die letzten 7 Tage bzw. ab Montag dieser Woche bis heute + 7. */
export function zeitraum(heute) {
  const a = addDays(heute, -6), w = startOfWeek(heute);
  return { von: a < w ? a : w, bis: addDays(heute, VORSCHAU_TAGE) };
}

/** Schrittziel wie auf der Startseite (1.000–100.000, sonst 10.000). */
export function schrittziel(v) {
  const g = Number(v);
  return Number.isFinite(g) && g >= 1000 && g <= 100000 ? Math.round(g) : 8000; // Standard wie core/schritte.js
}

function trainingVon(pl) {
  const d = pl?.day;
  if (!d || pl.skipped) return null;
  const min = pos(d.est_min) ?? pos(d.budget_min);
  return {
    titel: kurz(d.title || 'Training', 60) || 'Training',
    typ: kurz(d.type || '', 20),
    minuten: min,
    zeit: UHR.test(String(pl.time || '')) ? pl.time : null,
    uebungen: Array.isArray(d.exercises) ? d.exercises.length : 0
  };
}

function zieleVon(g) {
  if (!g) return null;
  return { kcal: pos(g.kcal), eiweiss: pos(g.protein), kohlenhydrate: pos(g.carbs), fett: pos(g.fat), wasser_ml: pos(g.water_ml) };
}

/** Alle Einträge der Nahrungsergänzung an einem Tag (wie die Liste unter Essen), mit Uhrzeiten, wenn an dem Wochentag
 *  eine Erinnerung geplant ist. genommen nur aus den Häkchen dieses Tages. */
function ergaenzungAm(supps, datum, genommen) {
  const ab = new Set(Array.isArray(genommen) ? genommen : []);
  const plan = new Map(einnahmenAm(supps, datum, [...ab]).map(x => [x.id, x]));
  return supps.slice(0, 15).map(s => {
    const x = plan.get(s.id);
    return { name: kurz(s.name, 40), dosis: kurz(s.dose, 24), zeiten: x?.geplant ? x.zeiten.slice(0, 4) : [], geplant: !!x?.geplant, genommen: ab.has(s.id) };
  }).sort((a, b) => (a.zeiten[0] || '99:99').localeCompare(b.zeiten[0] || '99:99') || a.name.localeCompare(b.name, 'de'));
}

/**
 * Datenstand für die Widgets. Eingabe (gesammelt von startWidgets bzw. im Test):
 *  heute 'JJJJ-MM-TT', jetzt Date, profil (gibt es ein Profil?), prefs, foodlog (Einträge von heute), metrics (Liste),
 *  supplements, sessions, activities, xp, pauses, plan, planTage {datum: plannedFor(datum)}, ziele {datum: goalsFor(datum)},
 *  health {an, am, werte: todayHealth(…), woche: [{datum, schritte}]}.
 * @returns {object|null} null ohne Profil (die Widgets zeigen dann „Noch keine Daten – STRIVON öffnen“)
 */
export function widgetDaten(e = {}) {
  const heute = String(e.heute || '');
  if (!e.profil || !TAG.test(heute)) return null;
  const jetzt = e.jetzt instanceof Date && !Number.isNaN(+e.jetzt) ? e.jetzt : new Date();
  const p = e.prefs || {}, mods = p.modules || {};
  const health = e.health?.an ? e.health : null;
  const module = {
    essen: mods.nutrition !== false,
    wasser: p.water !== false,
    ergaenzung: p.supps !== false,
    gamification: mods.gamification !== false,
    health: !!health
  };

  // Erledigtes je Tag: abgeschlossene Einheiten und erfasste Aktivitäten
  const proTag = new Map();
  const zaehle = (d, sek) => { const x = proTag.get(d) || { n: 0, sek: 0 }; x.n++; x.sek += Math.max(0, Number(sek) || 0); proTag.set(d, x); };
  for (const s of e.sessions || []) if (s?.status === 'done' && TAG.test(s.date || '')) zaehle(s.date, sessionDurationSec(s));
  for (const a of e.activities || []) if (TAG.test(a?.date || '')) zaehle(a.date, a.duration_sec);
  const metrik = new Map((e.metrics || []).filter(m => m && TAG.test(m.date || m.id || '')).map(m => [m.date || m.id, m]));
  const supps = (e.supplements || []).filter(s => s?.id && s.name);

  const { von, bis } = zeitraum(heute);
  const tage = [];
  for (let d = von; d <= bis; d = addDays(d, 1)) {
    const pl = e.planTage?.[d] || null;
    const fertig = d <= heute ? proTag.get(d) : null;
    const t = { datum: d, training: trainingVon(pl), ausgelassen: !!pl?.skipped, erledigt: fertig?.n || 0, minuten: Math.round((fertig?.sek || 0) / 60) };
    if (d >= heute && module.essen) {
      t.ziele = zieleVon(e.ziele?.[d]);
      if (module.ergaenzung) t.ergaenzung = ergaenzungAm(supps, d, d === heute ? metrik.get(d)?.supps : []);
    }
    tage.push(t);
  }

  const essen = (e.foodlog || []).filter(x => x?.date === heute && x.food);
  const sum = totals(essen);
  // Bewegung, die heute zum Kalorienziel dazukommt (Widgets: übrig = Ziel + Bewegung − gegessen). Nie doppelt:
  // aktive Energie (Apple Health, live bzw. abgeglichen) oder die Summe der Trainings – der größere Wert. Aus → 0.
  let bewegung = 0;
  const anrechnen = module.essen && p.burnCredit !== false;
  if (anrechnen) {
    const live = health && health.werte?.tag === heute ? health.werte.kcal : null;
    const hs = [live, metrik.get(heute)?.active_kcal].map(Number).filter(v => Number.isFinite(v) && v > 0);
    bewegung = kcalBudget({ goal: e.ziele?.[heute]?.kcal, health: hs.length ? Math.max(...hs) : null, training: trainingBurn(heute, e.sessions, e.activities).kcal }).credited;
  }
  const heuteWerte = {
    kcal: null0(sum.kcal.value), eiweiss: null0(sum.protein.value), kohlenhydrate: null0(sum.carbs.value), fett: null0(sum.fat.value),
    eintraege: essen.length, wasser_ml: null0(metrik.get(heute)?.water_ml), bewegung_kcal: bewegung, bewegung_an: anrechnen
  };

  let serie = null;
  if (module.gamification) {
    const aktiv = [...proTag.keys()].filter(d => d <= heute);
    const st = streak({ activeDays: aktiv, plannedWeekdays: (e.plan?.days || []).map(d => d.weekday).filter(Number.isInteger), pauses: e.pauses || [], today: heute });
    const lv = levelFor(totalXP((e.xp || []).filter(x => Number.isFinite(x?.xp))));
    serie = { tage: st.days, level: lv.level, xp_im_level: Math.round(lv.into), xp_bis_naechstes: Math.round(lv.need) };
  }

  let gesundheit = null;
  if (health) {
    const w = health.werte || {};
    gesundheit = {
      tag: TAG.test(w.tag || '') ? w.tag : null,
      schritte: wert(w.schritte, 150000),
      schrittziel: schrittziel(p.stepGoal),
      kcal_aktiv: wert(w.kcal, 10000),
      schlaf_min: wert(w.schlaf_min, 1440),
      schlafindex: wert(w.index?.wert, 100),
      woche: (health.woche || []).filter(x => TAG.test(x?.datum || '') && x.datum <= heute).map(x => ({ datum: x.datum, schritte: wert(x.schritte, 150000) }))
        .filter(x => x.schritte != null).sort((a, b) => a.datum.localeCompare(b.datum)).slice(-7),
      stand: Number.isFinite(health.am) ? new Date(health.am).toISOString() : null
    };
  }

  return {
    v: WIDGET_VERSION,
    erstellt: jetzt.toISOString(),
    tag: heute,
    module,
    heute: heuteWerte,
    tage,
    einheiten_pro_woche: Array.isArray(e.plan?.days) ? e.plan.days.length : 0,
    serie,
    health: gesundheit
  };
}

// ------------------------------------------------------------------ Tipp auf ein Widget → passende Seite
const ZIELE = { start: 'today', essen: 'nutrition', training: 'training', kalender: 'calendar', fortschritt: 'progress', session: 'session' }; // session: Tipp auf die Pause-Anzeige
const KAMERA = { essen: 'meal', barcode: 'barcode' };

/** Widget-Link strivon://oeffnen/<ziel> → {route, kamera} oder null (alles andere, z. B. strivon://anmeldung, bleibt unberührt).
 *  strivon://oeffnen/kamera?modus=essen|barcode öffnet „Essen“ und darin direkt die Kamera. */
export function widgetZiel(url) {
  let u;
  try { u = new URL(String(url || '')); } catch { return null; }
  if (u.protocol !== 'strivon:' || u.hostname.toLowerCase() !== 'oeffnen') return null;
  const teil = u.pathname.replace(/^\/+|\/+$/g, '').toLowerCase();
  if (teil === 'kamera') return { route: 'nutrition', kamera: KAMERA[u.searchParams.get('modus')] || 'meal' };
  return ZIELE[teil] ? { route: ZIELE[teil], kamera: null } : null;
}

/** Link eines Widgets öffnen; true, wenn es ein Widget-Link war. */
export function widgetLinkOeffnen(url) {
  const z = widgetZiel(url);
  if (z) oeffnen(z);
  return !!z;
}

function oeffnen(z) {
  if (location.hash !== `#${z.route}`) location.hash = z.route;
  if (!z.kamera) return;
  // Kamera erst, wenn die App fertig gestartet ist und „Essen“ wirklich offen ist (ohne Anmeldung z. B. nicht)
  const bis = Date.now() + 12000;
  const versuch = () => {
    if (Date.now() > bis) return;
    if (document.getElementById('boot') || location.hash !== `#${z.route}` || !document.querySelector('main')?.childElementCount) { setTimeout(versuch, 200); return; }
    setTimeout(() => { import('../views/nutrition.js').then(m => m.cameraSheet(undefined, z.kamera)).catch(() => {}); }, 250);
  };
  versuch();
}

// ------------------------------------------------------------------ iOS-App: Datenstand schreiben
let gestartet = false, letzterVergleich = '', letzteZeit = 0, kette = Promise.resolve(), healthStand = null;
const HEALTH_FRISCH_MS = 10 * 60e3;

async function healthWerte({ frisch = false } = {}) {
  try {
    const H = await import('../views/applehealth.js');
    if (!H.healthOn()) { healthStand = null; return { an: false }; }
    const { localDate } = await import('./util.js');
    if (!frisch && healthStand && Date.now() - healthStand.am < HEALTH_FRISCH_MS && healthStand.werte?.tag === localDate()) return healthStand;
    const N = await import('../native.js');
    const NH = await import('./nativehealth.js');
    const res = await N.healthLesen(7);
    healthStand = { an: true, am: Date.now(), werte: NH.todayHealth(res), woche: (Array.isArray(res?.tage) ? res.tage : []).map(t => ({ datum: t?.datum, schritte: t?.schritte })) };
    noteHealthBurn(healthStand.werte?.tag, healthStand.werte?.kcal); // Essen und Start rechnen damit das Budget (Ziel + Bewegung)
    return healthStand;
  } catch {
    return healthStand || { an: true, am: Date.now(), werte: null, woche: [] };
  }
}

async function sammeln({ healthFrisch = false } = {}) {
  const [{ store }, A, { goalsFor }, { localDate }] = await Promise.all([
    import('../store.js'), import('../app.js'), import('../views/nutri-overview.js'), import('./util.js')
  ]);
  if (!A.profile()) return null;
  const jetzt = new Date(), heute = localDate(jetzt), { von, bis } = zeitraum(heute);
  const planTage = {}, ziele = {};
  for (let d = von; d <= bis; d = addDays(d, 1)) {
    planTage[d] = A.plannedFor(d);
    if (d >= heute) ziele[d] = goalsFor(d);
  }
  return widgetDaten({
    heute, jetzt, profil: true, prefs: A.prefs(),
    foodlog: store.all('foodlog').filter(x => x.date === heute), metrics: store.all('metrics'),
    supplements: store.meta('supplements', []) || [], sessions: store.all('sessions'), activities: store.all('activities'),
    xp: store.all('xp'), pauses: store.meta('pauses', []) || [], plan: A.plan(), planTage, ziele,
    health: await healthWerte({ frisch: healthFrisch })
  });
}

/** Aktueller Datenstand, wie er an die Widgets ginge (zum Prüfen; schreibt nichts). */
export const widgetStand = () => sammeln();

/** Datenstand schreiben (nacheinander, nie parallel). Unverändert → höchstens alle 15 min neu (für „Stand …“). */
function senden(opt = {}) {
  kette = kette.then(async () => {
    const N = await import('../native.js');
    const daten = await sammeln(opt);
    const vergleich = daten ? JSON.stringify({ ...daten, erstellt: 0, health: daten.health && { ...daten.health, stand: 0 } }) : 'null';
    if (vergleich === letzterVergleich && Date.now() - letzteZeit < 15 * 60e3) return;
    await N.widgetDatenSetzen(daten ? JSON.stringify(daten) : null);
    letzterVergleich = vergleich;
    letzteZeit = Date.now();
  }).catch(() => {});
  return kette;
}

/** Einmal je App-Start (main.js): Links der Widgets annehmen, Datenstand beim Start, nach Änderungen (gebündelt), beim
 *  Wechsel in den Hintergrund und nach Mitternacht schreiben. */
export async function startWidgets() {
  if (gestartet || typeof window === 'undefined') return;
  gestartet = true;
  const N = await import('../native.js');
  if (!N.isNative()) return;
  N.onAppLink(widgetLinkOeffnen);
  if (!(await N.hasPlugin('StrivonNative'))) return;
  const { store } = await import('../store.js');
  let t = 0, mitternacht = 0;
  const bald = (ms = 2500) => { clearTimeout(t); t = setTimeout(() => senden(), ms); };
  store.on(c => { if (c !== 'status') bald(); });
  document.addEventListener('strivon:resume', () => { clearTimeout(t); senden({ healthFrisch: true }); });
  document.addEventListener('strivon:health-geaendert', () => { clearTimeout(t); t = setTimeout(() => senden({ healthFrisch: true }), 1500); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) { clearTimeout(t); senden(); } });
  N.onNative('App', 'appStateChange', s => { if (s && !s.isActive) { clearTimeout(t); senden(); } });
  const tageswechsel = () => {
    clearTimeout(mitternacht);
    const j = new Date(), m = new Date(j.getFullYear(), j.getMonth(), j.getDate() + 1, 0, 0, 5);
    mitternacht = setTimeout(() => { senden({ healthFrisch: true }); tageswechsel(); }, Math.min(m - j, 6 * 3600e3));
  };
  tageswechsel();
  bald(2500);
}
