// Gemeinsame Domänen-Helfer: Katalog, Profil, Präferenzen, Plan, Sessions, XP, Einwilligungen.

import { store } from './store.js';
import { localDate, weekdayMon0, uid } from './core/util.js';
import { award, XP_RULES } from './core/xp.js';
import { generatePlan, refreshEstimates, ENGINE_VERSION } from './core/plan.js';
import { planProfile } from './core/ziele.js';
import { customVariant, isCustomId } from './core/sports.js';

export const app = { catalog: [], byId: new Map(), foods: [], foodSource: null, catalogReady: false };

export async function loadCatalog() {
  if (app.catalogReady) return app;
  try {
    const m = await import('./data/exercises.js');
    app.catalog = m.EXERCISES || [];
  } catch (e) { console.error('Katalog', e); app.catalog = []; }
  app.byId = new Map(app.catalog.map(v => [v.id, v]));
  syncCustomExercises();
  app.catalogReady = true;
  return app;
}

// Eigene Übungen (Sammlung „myexercises“, nur im eigenen Konto) – stehen in app.byId wie Katalogvarianten,
// damit Session, Verlauf, Analyse, Bestleistungen und Coach sie ohne Sonderfälle finden. Nicht im Plan-Generator.
function syncCustomExercises() {
  for (const id of [...app.byId.keys()]) if (isCustomId(id)) app.byId.delete(id);
  for (const d of store.all('myexercises')) { const v = customVariant(d); if (v) app.byId.set(v.id, v); }
}
syncCustomExercises();
store.on(c => { if (c === 'myexercises' || c === '*') syncCustomExercises(); });
/** Eigene Übungen (ohne archivierte), alphabetisch. */
export function customExercises({ archived = false } = {}) {
  return [...app.byId.values()].filter(v => v.custom && (archived || !v.archived)).sort((a, b) => a.name.localeCompare(b.name, 'de'));
}
export async function loadFoods() {
  if (app.foods.length) return app.foods;
  try { const m = await import('./data/foods.js'); app.foods = (m.FOODS || []).map(f => ({ ...f, source: m.FOOD_SOURCE?.label || 'STRIVON-Basiskatalog' })); app.foodSource = m.FOOD_SOURCE; }
  catch (e) { console.error('Lebensmittel', e); }
  return app.foods;
}
export const V = id => app.byId.get(id);
export const vname = id => V(id)?.name || 'Unbekannte Übung';

export const DEFAULT_PREFS = {
  units: 'kg', dist: 'km', clock24: true,
  modules: { nutrition: true, endurance: true, health: true, community: true, gamification: true, coach: true },
  showEnergy: true, showMacros: true, showWeight: true, water: true, waterGoal: 2000,
  rir: false, rpe: false, restDefault: 90, autoRest: true, haptics: true, audioCues: false, voice: true,
  theme: 'dark', reduceMotion: false, dashboard: ['today', 'nutrition', 'week', 'recovery', 'quick', 'trend'],
  coachMemory: true, coachData: { training: true, nutrition: false, health: false },
  coachBuddy: true, coachPos: 'auto', // STRIVON-Coach als Figur mit Tipps; Platz: wechselnd (auto), fest unten links (bl) oder oben rechts (tr)
  bar: 20, plates: [{ w: 25, n: 2 }, { w: 20, n: 4 }, { w: 15, n: 2 }, { w: 10, n: 2 }, { w: 5, n: 2 }, { w: 2.5, n: 2 }, { w: 1.25, n: 2 }],
  favorites: [], liveShare: false
};
export function prefs() {
  const p = store.meta('prefs', {});
  return { ...DEFAULT_PREFS, ...p, modules: { ...DEFAULT_PREFS.modules, ...(p.modules || {}) }, coachData: { ...DEFAULT_PREFS.coachData, ...(p.coachData || {}) } };
}
export function setPrefs(patch) {
  const cur = store.meta('prefs', {});
  store.setMeta('prefs', { ...cur, ...patch });
  applyA11y();
}
export function applyA11y() {
  document.documentElement.classList.toggle('reduce-motion', !!prefs().reduceMotion);
  applyTheme();
}

/** Design: 'dark' (Standard), 'light' oder 'system'. Ergebnis steht in <html data-theme>. */
export function resolvedTheme() {
  const t = prefs().theme;
  if (t === 'light') return 'light';
  if (t === 'system') { try { return matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'; } catch { return 'dark'; } }
  return 'dark';
}
export function applyTheme() {
  const root = document.documentElement, theme = resolvedTheme();
  if (root.dataset.theme === theme) return;
  root.dataset.theme = theme;
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', theme === 'light' ? '#FFFFFF' : '#050505');
  document.dispatchEvent(new CustomEvent('strivon:theme', { detail: { theme } }));
}
try { matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => { if (prefs().theme === 'system') applyTheme(); }); } catch { /* alte Browser */ }
export const mod = k => prefs().modules[k] !== false;

export function profile() { return store.meta('profile', null); }
// Dauer-Schätzungen gespeicherter Pläne einmal je Plan (und Katalogstand) neu rechnen – ältere waren zu knapp
const geschaetzt = new WeakMap();
export function plan() {
  const p = store.meta('plan', null);
  if (p && app.catalogReady && geschaetzt.get(p) !== app.byId.size) { refreshEstimates(p, app.byId); geschaetzt.set(p, app.byId.size); }
  return p;
}

/** Neue Planversion speichern; alte Versionen bleiben erhalten, vergangene Workouts unverändert. */
export function savePlan(p, reason = 'Neu erstellt') {
  const prev = plan();
  const version = (prev?.version || 0) + 1;
  const doc = { ...p, plan_id: prev?.plan_id || uid('plan'), version, reason, saved_at: new Date().toISOString() };
  store.put('planversions', { id: `${doc.plan_id}_v${version}`, plan: doc, reason, version });
  store.setMeta('plan', doc);
  return doc;
}

export function regeneratePlan(profileData) {
  // Mehrere Ziele (profile.goals) → eine Ausrichtung für den Generator, z. B. Abnehmen + Muskelaufbau → Muskelaufbau
  const p = generatePlan(planProfile(profileData), app.catalog, { seed: profileData.seed || 'athvx' });
  return p;
}

/** Trainingszeiten: je Wochentag (0 = Mo) eine Uhrzeit „HH:MM“, optional Ort (Freitext). */
export function schedule() { const s = store.meta('schedule', {}) || {}; return { times: s.times || {}, place: s.place || '', remindMin: s.remindMin ?? 30 }; }
export function setSchedule(patch) { store.setMeta('schedule', { ...schedule(), ...patch }); }
export function timeFor(dateStr, day) {
  const ov = store.meta('overrides', {})[dateStr];
  const t = schedule().times;
  return ov?.time || t[weekdayMon0(dateStr)] || (day ? t[day.weekday] : null) || null;
}

/** Geplanter Tag für ein Datum (inkl. Kalender-Overrides und Uhrzeit). */
export function plannedFor(dateStr) {
  const r = plannedRaw(dateStr);
  if (r?.day) r.time = timeFor(dateStr, r.day);
  return r;
}
function plannedRaw(dateStr) {
  const p = plan(); if (!p) return null;
  const ov = store.meta('overrides', {})[dateStr];
  if (ov?.skip) return { skipped: true, reason: ov.reason };
  if (ov?.day_id) { const d = p.days.find(x => x.id === ov.day_id); if (d) return { day: d, moved: true }; }
  const wd = weekdayMon0(dateStr);
  // Wenn ein Tag dieses Wochentags auf ein anderes Datum verschoben wurde, hier nicht mehr anzeigen
  const d = p.days.find(x => x.weekday === wd);
  if (!d) return null;
  const movedAway = Object.entries(store.meta('overrides', {})).some(([, o]) => o.day_id === d.id && o.from === dateStr);
  if (movedAway) return { skipped: true, reason: 'verschoben' };
  return { day: d };
}

export function sessions() { return store.all('sessions'); }
// Sortierte Listen je Datenstand zwischenspeichern (werden pro Ansicht oft mehrfach gebraucht); Rückgabe immer als Kopie.
const listMemo = {};
function memoList(key, coll, make) {
  const rev = store.rev(coll), m = listMemo[key];
  if (m && m.rev === rev && m.store === store.scope) return m.list.slice();
  const list = make(); listMemo[key] = { rev, store: store.scope, list };
  return list.slice();
}
const byDesc = k => (a, b) => { const x = a[k] || '', y = b[k] || ''; return x < y ? 1 : x > y ? -1 : 0; };
export function doneSessions() { return memoList('done', 'sessions', () => store.all('sessions').filter(s => s.status === 'done').sort(byDesc('started_at'))); }
export function activeSession() { return store.all('sessions').find(s => s.status === 'active' || s.status === 'paused') || null; }
export function activities() { return memoList('acts', 'activities', () => store.all('activities').sort(byDesc('start'))); }

export function grantXP(id, type) {
  if (!mod('gamification')) return 0;
  const ledger = store.all('xp');
  const r = award(ledger, { id, type });
  if (r.awarded > 0) { store.put('xp', r.entry); }
  return r.awarded;
}

export function activeDays() {
  const s = new Set();
  for (const x of doneSessions()) s.add(x.date);
  for (const a of activities()) s.add(a.date);
  return [...s];
}

/** Einwilligungsprotokoll (Kap. 45): Version, Zeitpunkt, Widerruf. */
export const CONSENT_VERSION = '2026-12';
export const CONSENTS = {
  account: 'Speicherung meiner Daten im STRIVON-Konto auf dem Server (keine Weitergabe)',
  terms: 'Nutzungshinweise (kein Medizinprodukt, keine Diagnose)',
  ai_coach: 'STRIVON-Coach darf freigegebene Daten verwenden',
  ai_photo: 'Foto-/Etikettanalyse durch KI',
  ai_websearch: 'Produktsuche per KI-Websuche',
  community: 'Öffentliches Community-Profil',
  live: 'Live-Status „trainiert gerade“',
  health: 'Gesundheitswerte speichern',
  voice: 'Spracheingabe',
  cycle: 'Zyklusdaten speichern und auswerten',
  applehealth: 'Apple Health'
};
export function consent(scope) {
  const c = store.get('consents', scope);
  return !!(c && c.granted && !c.revoked_at);
}
export function setConsent(scope, granted) {
  const prev = store.get('consents', scope);
  store.put('consents', {
    id: scope, scope, version: CONSENT_VERSION, granted: !!granted,
    granted_at: granted ? new Date().toISOString() : prev?.granted_at || null,
    revoked_at: granted ? null : new Date().toISOString(),
    log: [...(prev?.log || []), { at: new Date().toISOString(), granted: !!granted, version: CONSENT_VERSION }].slice(-50)
  });
}

export function today() { return localDate(); }

export function greeting() {
  const h = new Date().getHours();
  return h < 5 ? 'Gute Nacht' : h < 11 ? 'Guten Morgen' : h < 17 ? 'Hallo' : h < 22 ? 'Guten Abend' : 'Gute Nacht';
}

export const SPORTS = {
  run: { name: 'Laufen', icon: 'run' }, bike: { name: 'Radfahren', icon: 'bike' }, swim: { name: 'Schwimmen', icon: 'swim' },
  walk: { name: 'Gehen', icon: 'route' }, hike: { name: 'Wandern', icon: 'route' }, row: { name: 'Rudern', icon: 'route' }, hiit: { name: 'HIIT', icon: 'bolt' },
  yoga: { name: 'Yoga/Mobility', icon: 'body' }, team: { name: 'Teamsport', icon: 'users' }, other: { name: 'Sonstiges', icon: 'route' },
  strength: { name: 'Krafttraining', icon: 'dumbbell' }, mobility: { name: 'Mobility', icon: 'body' }
};
export const DAYTYPE_ICON = { strength: 'dumbbell', run: 'run', bike: 'bike', swim: 'swim', mobility: 'body' };

export { ENGINE_VERSION, XP_RULES };
