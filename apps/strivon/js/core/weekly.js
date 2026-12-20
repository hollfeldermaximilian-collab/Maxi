// Wochenfazit, Coach-Stil und Essensideen – reine Rechenlogik ohne DOM (testbar).
// Grundsatz: Die KI darf formulieren und erkennen, Zahlen kommen aus den eigenen Daten bzw. dem Basiskatalog.

import { addDays, isoWeek, round, weekdayMon0 } from './util.js';
import { sessionSummary, newPRs } from './stats.js';
import { smoothWeights } from './body.js';
import { NUTRIENTS, snapshot, scale, totals, recipeNutrition } from './nutrition.js';

export const WEEKLY_VERSION = 'weekly-1.0';

// ------------------------------------------------------------------ Coach-Stil
export const COACH_STYLES = {
  locker: { name: 'Locker', desc: 'Freundlich und motivierend, per du.' },
  streng: { name: 'Streng', desc: 'Direkt und fordernd, klare Ansagen – nie abwertend.' },
  sachlich: { name: 'Sachlich', desc: 'Nüchtern, Zahlen zuerst, keine Floskeln.' }
};
export const normStyle = s => (COACH_STYLES[s] ? s : 'locker');

/** Zeile für KI-Prompts: legt nur den Ton fest, nie die Fakten oder Sicherheitsregeln. */
export function stylePrompt(style) {
  const s = normStyle(style);
  const base = {
    locker: 'TON: locker und motivierend, per du, gern ein kurzer anerkennender Satz – ehrlich, ohne Übertreibung.',
    streng: 'TON: streng und direkt wie ein fordernder Trainer, per du, klare Ansagen, Ausreden nicht durchgehen lassen – aber nie abwertend, beleidigend oder zu Überlastung drängend.',
    sachlich: 'TON: sachlich und nüchtern, Zahlen und Fakten zuerst, keine Floskeln, keine Ausrufezeichen.'
  }[s];
  return `${base} Der Ton ändert nichts an Fakten, Sicherheitsregeln oder Grenzen.`;
}

/** Überschrift des Wochenfazits je Stil – gleiche Fakten, anderer Ton. */
export function styleHeadline(style, r) {
  const s = normStyle(style), { planned, done } = r.plan;
  const n = r.training.sessions + r.endurance.count;
  if (!n && !r.nutrition.days_logged) return { locker: 'Ruhige Woche – nächste Woche legen wir wieder los.', streng: 'Diese Woche: nichts erfasst. Das ändern wir.', sachlich: 'Keine Einheiten und keine Ernährungseinträge erfasst.' }[s];
  if (planned > 0) {
    const all = done >= planned;
    return {
      locker: all ? `Stark! Alle ${planned} geplanten Einheiten geschafft.` : `${done} von ${planned} geplanten Einheiten – gut dabei!`,
      streng: all ? `${planned} von ${planned}. So geht das – nächste Woche genauso.` : `${done} von ${planned}. ${planned - done} ${planned - done === 1 ? 'fehlt' : 'fehlen'} – nächste Woche alle.`,
      sachlich: `${done} von ${planned} geplanten Einheiten erledigt (${r.plan.adherence_pct} %).`
    }[s];
  }
  return { locker: `${n} ${n === 1 ? 'Einheit' : 'Einheiten'} diese Woche – weiter so!`, streng: `${n} ${n === 1 ? 'Einheit' : 'Einheiten'}. Ohne Plan geht Potenzial verloren.`, sachlich: `${n} ${n === 1 ? 'Einheit' : 'Einheiten'} erfasst, kein Wochenplan hinterlegt.` }[s];
}

// ------------------------------------------------------------------ Wochenfazit
const pct = (a, b) => (b > 0 ? Math.round((a / b - 1) * 100) : null);
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const fmt1 = v => String(round(v, 1)).replace('.', ',');

/**
 * Kennzahlen einer Woche (Mo–So) aus echten Daten.
 * input: { start, today?, sessions, activities, foodlog, metrics, planned: [{date, title, skipped}], byId: Map, goalsFor?: date → {kcal, protein}, names?: id → Name }
 */
export function weekReview(input) {
  const { start, sessions = [], activities = [], foodlog = [], metrics = [], planned = [], byId = new Map(), goalsFor = null, names = null } = input;
  const end = addDays(start, 6);
  const last = input.today && input.today < end ? input.today : end; // laufende Woche: nur bis heute
  const inW = d => d >= start && d <= last;
  const done = sessions.filter(s => s.status === 'done');
  const wk = done.filter(s => inW(s.date)).sort((a, b) => (a.started_at || '').localeCompare(b.started_at || ''));
  const prevStart = addDays(start, -7), prevEnd = addDays(start, -1);
  const prev = done.filter(s => s.date >= prevStart && s.date <= prevEnd);

  // Training
  const sum = list => list.reduce((a, s) => { const m = sessionSummary(s, byId); a.volume += m.volume_kg; a.sets += m.work_sets; a.sec += m.duration_sec; return a; }, { volume: 0, sets: 0, sec: 0 });
  const cur = sum(wk), pv = sum(prev);
  const training = {
    sessions: wk.length, minutes: Math.round(cur.sec / 60), work_sets: cur.sets, volume_kg: round(cur.volume, 0),
    prev_sessions: prev.length, prev_volume_kg: round(pv.volume, 0), volume_change_pct: cur.volume > 0 && pv.volume > 0 ? pct(cur.volume, pv.volume) : null
  };

  // Plan-Treue: ausgelassene Tage zählen nicht als verpasst („ohne Strafe“), werden aber genannt
  const pl = planned.filter(p => inW(p.date));
  const doneDates = new Set(wk.map(s => s.date));
  const plannedReal = pl.filter(p => !p.skipped);
  const hit = plannedReal.filter(p => doneDates.has(p.date)).length;
  const plannedDates = new Set(pl.map(p => p.date));
  const plan = { planned: plannedReal.length, done: hit, skipped: pl.length - plannedReal.length, extra: [...doneDates].filter(d => !plannedDates.has(d)).length, adherence_pct: plannedReal.length ? Math.round(hit / plannedReal.length * 100) : null, missed: plannedReal.filter(p => !doneDates.has(p.date)).map(p => ({ date: p.date, title: p.title || '' })) };

  // Bestleistungen (erste Einheit einer Übung ist Ausgangswert, kein PR)
  const best = new Map();
  for (const s of wk) for (const p of newPRs(s, done, byId)) {
    const k = `${p.variant_id}|${p.kind}`;
    if (!best.has(k) || p.value > best.get(k).value) best.set(k, { ...p, date: s.date, name: names ? names(p.variant_id) : (byId.get(p.variant_id)?.name || p.variant_id) });
  }
  const KIND_ORDER = { e1rm: 0, weight: 1, reps: 2, volume: 3 };
  const prs = [...best.values()].sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind]);

  // Ausdauer
  const acts = activities.filter(a => inW(a.date));
  const endurance = { count: acts.length, distance_km: round(acts.reduce((a, x) => a + (x.distance_m || 0), 0) / 1000, 1), minutes: Math.round(acts.reduce((a, x) => a + (x.duration_sec || 0), 0) / 60) };

  // Ernährung (nur Tage mit Einträgen; fehlende Werte bleiben unbekannt)
  const byDay = new Map();
  for (const e of foodlog) if (inW(e.date)) { if (!byDay.has(e.date)) byDay.set(e.date, []); byDay.get(e.date).push(e); }
  const dayT = [...byDay.entries()].map(([d, es]) => ({ d, t: totals(es) }));
  const kcals = dayT.map(x => x.t.kcal.value).filter(v => v != null), prots = dayT.map(x => x.t.protein.value).filter(v => v != null);
  let protein_goal_days = null, kcal_goal_days = null;
  if (goalsFor && dayT.length) {
    const g = dayT.map(x => ({ x, g: goalsFor(x.d) || {} }));
    const pg = g.filter(({ g }) => g.protein > 0), kg = g.filter(({ g }) => g.kcal > 0);
    if (pg.length) protein_goal_days = pg.filter(({ x, g }) => x.t.protein.value != null && x.t.protein.value >= g.protein * 0.9).length;
    if (kg.length) kcal_goal_days = kg.filter(({ x, g }) => x.t.kcal.value != null && Math.abs(x.t.kcal.value - g.kcal) <= g.kcal * 0.1).length;
  }
  const days = Math.max(1, Math.min(7, Math.round((new Date(last) - new Date(start)) / 86400000) + 1));
  const nutrition = { days_logged: byDay.size, days, avg_kcal: kcals.length ? Math.round(kcals.reduce((a, b) => a + b, 0) / kcals.length) : null, avg_protein: prots.length ? Math.round(prots.reduce((a, b) => a + b, 0) / prots.length) : null, protein_goal_days, kcal_goal_days };

  // Schlaf
  const mw = metrics.filter(m => inW(m.date || m.id));
  const sl = mw.map(m => m.sleep_min).filter(v => v > 0);
  const sleep = { nights: sl.length, avg_h: sl.length ? round(sl.reduce((a, b) => a + b, 0) / sl.length / 60, 1) : null };

  // Körpertrend: geglätteter Gewichtstrend am Wochenende vs. Tag vor Wochenbeginn
  const wm = {};
  for (const m of metrics) if (m.weight != null) wm[m.date || m.id] = m.weight;
  const wd = Object.keys(wm).sort();
  let body = { measurements: wd.filter(inW).length, trend_start: null, trend_end: null, change_kg: null };
  if (wd.length && wd[0] <= last) {
    const pts = []; for (let d = wd[0] < addDays(start, -120) ? addDays(start, -120) : wd[0]; d <= last; d = addDays(d, 1)) pts.push({ date: d, v: wm[d] ?? null });
    const sm = smoothWeights(pts);
    const at = d => { for (let i = sm.length - 1; i >= 0; i--) if (sm[i].date <= d) return sm[i].trend; return null; };
    const a = at(addDays(start, -1)), b = at(last);
    body = { ...body, trend_start: a, trend_end: b, change_kg: a != null && b != null && body.measurements > 0 ? round(b - a, 1) : null };
  }

  const r = { version: WEEKLY_VERSION, start, end, last, kw: isoWeek(start), running: last < end, training, plan, prs, endurance, nutrition, sleep, body };
  return { ...r, ...weekLists(r) };
}

/** Regelbasierte Listen: was lief gut, was fehlt, Fokus nächste Woche, fehlende Daten. */
export function weekLists(r) {
  const good = [], missing = [], focus = [], nodata = [];
  const { training: t, plan: p, prs, endurance: e, nutrition: n, sleep: s, body: b } = r;
  if (p.planned > 0 && p.done >= p.planned) good.push(`Alle ${plural(p.planned, 'geplante Einheit', 'geplanten Einheiten')} erledigt.`);
  else if (t.sessions > 0) good.push(`${plural(t.sessions, 'Krafteinheit', 'Krafteinheiten')} erledigt (${t.minutes} min, ${t.work_sets} Arbeitssätze).`);
  if (p.extra > 0 && p.planned > 0) good.push(`${plural(p.extra, 'zusätzliche Einheit', 'zusätzliche Einheiten')} außerhalb des Plans.`);
  if (prs.length) good.push(`${plural(prs.length, 'neue Bestleistung', 'neue Bestleistungen')}: ${[...new Set(prs.map(x => x.name))].slice(0, 3).join(', ')}.`);
  if (t.volume_change_pct != null && t.volume_change_pct >= 5) good.push(`Trainingsvolumen +${t.volume_change_pct} % gegenüber der Vorwoche.`);
  if (e.count) good.push(`${plural(e.count, 'Ausdauer-Einheit', 'Ausdauer-Einheiten')}${e.distance_km ? `, ${fmt1(e.distance_km)} km` : ''}${e.minutes ? `, ${e.minutes} min` : ''}.`);
  if (n.days_logged >= Math.min(5, n.days)) good.push(`Ernährung an ${n.days_logged} von ${n.days} Tagen erfasst.`);
  if (n.protein_goal_days != null && n.protein_goal_days >= 4) good.push(`Proteinziel an ${n.protein_goal_days} Tagen erreicht.`);
  if (s.avg_h != null && s.nights >= 3 && s.avg_h >= 7) good.push(`Ø ${fmt1(s.avg_h)} h Schlaf.`);

  const missedN = p.planned - p.done;
  if (missedN > 0) missing.push(`${plural(missedN, 'geplante Einheit', 'geplante Einheiten')} nicht gemacht.`);
  if (p.skipped > 0) missing.push(`${plural(p.skipped, 'Einheit', 'Einheiten')} bewusst ausgelassen (zählt nicht als verpasst).`);
  if (t.volume_change_pct != null && t.volume_change_pct <= -20) missing.push(`Trainingsvolumen ${t.volume_change_pct} % gegenüber der Vorwoche.`);
  if (n.days_logged > 0 && n.days_logged < Math.min(5, n.days)) missing.push(`Ernährung nur an ${n.days_logged} von ${n.days} Tagen erfasst – Durchschnittswerte sind unvollständig.`);
  if (n.protein_goal_days != null && n.days_logged >= 3 && n.protein_goal_days < Math.ceil(n.days_logged / 2)) missing.push(`Proteinziel nur an ${n.protein_goal_days} von ${n.days_logged} erfassten Tagen erreicht.`);
  if (s.avg_h != null && s.nights >= 3 && s.avg_h < 6.5) missing.push(`Nur Ø ${fmt1(s.avg_h)} h Schlaf.`);

  if (!t.sessions && !e.count && !p.planned) nodata.push('Keine Einheiten erfasst.');
  if (!n.days_logged) nodata.push('Keine Ernährungseinträge.');
  if (!s.nights) nodata.push('Keine Schlafwerte.');
  if (!b.measurements) nodata.push('Kein Gewicht gemessen.');

  if (missedN > 0) focus.push(p.planned > 1 ? `Alle ${p.planned} Einheiten einplanen – feste Uhrzeiten helfen.` : 'Die geplante Einheit fest im Kalender eintragen.');
  if (s.avg_h != null && s.nights >= 3 && s.avg_h < 6.5) focus.push('Schlaf: Richtung 7–9 h pro Nacht.');
  if (n.protein_goal_days != null && n.days_logged >= 3 && n.protein_goal_days < Math.ceil(n.days_logged / 2)) focus.push('Protein: an jeder Mahlzeit eine Proteinquelle einbauen.');
  if (n.days_logged > 0 && n.days_logged < Math.min(5, n.days)) focus.push('Ernährung an mindestens 5 Tagen erfassen.');
  if (!t.sessions && !e.count) focus.push('Eine erste kurze Einheit eintragen – 20 Minuten reichen.');
  if (focus.length < 2 && t.sessions > 0) focus.push('Gewicht steigern, wo du oben im Wiederholungsbereich warst.');
  if (focus.length < 2 && t.volume_change_pct != null && t.volume_change_pct >= 25) focus.push('Volumen stieg deutlich – auf Erholung achten.');
  return { good, missing, focus: focus.slice(0, 3), nodata };
}

/** Kompakte, datensparsame Zusammenfassung für den KI-Text (keine Namen, keine Rohdaten). */
export function reviewForAI(r) {
  return {
    woche: `KW ${r.kw} (${r.start} bis ${r.end}${r.running ? ', läuft noch' : ''})`,
    training: { einheiten: r.training.sessions, minuten: r.training.minutes, arbeitssaetze: r.training.work_sets, volumen_kg: r.training.volume_kg, volumen_vorwoche_kg: r.training.prev_volume_kg, veraenderung_prozent: r.training.volume_change_pct },
    plan: { geplant: r.plan.planned, erledigt: r.plan.done, ausgelassen: r.plan.skipped, zusaetzlich: r.plan.extra },
    bestleistungen: r.prs.slice(0, 6).map(p => `${p.name}: ${p.kind} ${p.value}${p.prev != null ? ` (vorher ${p.prev})` : ''}`),
    ausdauer: r.endurance,
    ernaehrung: { tage_erfasst: r.nutrition.days_logged, von_tagen: r.nutrition.days, kcal_schnitt: r.nutrition.avg_kcal, protein_schnitt_g: r.nutrition.avg_protein, proteinziel_tage: r.nutrition.protein_goal_days },
    schlaf: r.sleep, gewicht_trend_kg: r.body.change_kg,
    lief_gut: r.good, fehlt: r.missing, fokus: r.focus, keine_daten: r.nodata
  };
}

/** Welche Woche zeigt die Karte auf „Heute“? Sonntag: laufende Woche, sonst die letzte abgeschlossene. */
export function reviewWeekFor(today) {
  const mon = addDays(today, -weekdayMon0(today));
  return weekdayMon0(today) === 6 ? mon : addDays(mon, -7);
}

// ------------------------------------------------------------------ Ernährungsweise & Allergien
const MEAT_CATS = new Set(['Fleisch & Wurst', 'Fisch & Meeresfrüchte']);
const ANIMAL_CATS = new Set(['Eier', 'Milchprodukte']);
const NONVEG_RE = /(fleisch|wurst|hähnchen|huhn|pute|rind|schwein|speck|bacon|schinken|salami|döner|kebab|hack|bolognese|burger|gulasch|chili con carne|fisch|lachs|thunfisch|sushi|garnele|krabbe|gelatine|fruchtgummi|lasagne)/i;
const NONVEGAN_RE = /(käse|milch|joghurt|quark|skyr|sahne|butter|\bei\b|eier|eiklar|rührei|honig|whey|molke|mayonnaise|croissant|pfannkuchen|keks|schokolade|cappuccino|kakao|speiseeis|nougat|pesto|bircher|spätzle|pizza|knuspermüsli|müsliriegel)/i;
// pflanzliche Alternativen („Sojaquark“, „Hafermilch“) sind keine Milchprodukte
const PLANT_RE = /(soja|hafer|mandel|reis|kokos|erbsen|pflanzen|cashew)[- ]?(milch|drink|quark|joghurt|sahne|käse|butter)/g;
const ALLERGENS = [
  { re: /(laktose|milch|lactose)/, cats: ['Milchprodukte'], words: /(milch|käse|joghurt|quark|skyr|sahne|butter|whey|molke|cappuccino|kakao|speiseeis|schokolade|rührei|pfannkuchen|pizza|lasagne|spätzle|croissant|keks|bircher|pesto)/i },
  { re: /(nuss|nüsse|schalenfr)/, cats: ['Nüsse & Samen'], words: /(nuss|nüsse|mandel|haselnuss|walnuss|cashew|pesto|nougat|knuspermüsli|müsliriegel)/i },
  { re: /(erdnuss)/, cats: [], words: /(erdnuss)/i },
  { re: /(gluten|weizen|zöliak)/, cats: ['Brot & Backwaren'], words: /(weizen|nudel|brot|brötchen|toast|couscous|bulgur|mehl|pizza|lasagne|spätzle|döner|burger|croissant|keks|pfannkuchen|müsli|hafer|cornflakes|schnitzel|fischstäbchen|brezel|knäcke|riegel)/i },
  { re: /(^ei$|^eier$|hühnerei|\bei\b)/, cats: ['Eier'], words: /(\bei\b|eier|eiklar|rührei|mayonnaise|pfannkuchen|spätzle|lasagne)/i },
  { re: /(fisch|meeresfr|krebs|garnele)/, cats: ['Fisch & Meeresfrüchte'], words: /(fisch|lachs|thunfisch|sushi|garnele|makrele|kabeljau|seelachs)/i },
  { re: /(soja)/, cats: [], words: /(soja|tofu|tempeh)/i },
  { re: /(sesam)/, cats: [], words: /(sesam|hummus|falafel)/i }
];

export function allergyTerms(str) { return String(str || '').split(/[,;\n]/).map(x => x.trim().toLowerCase()).filter(x => x.length >= 2); }

/** Prüft ein Lebensmittel bzw. eine Zutat gegen Ernährungsweise und Allergie-Stichwörter. Nur Namens-/Kategorieabgleich – keine Garantie. */
export function foodAllowed(food, { diet = 'omni', allergies = [] } = {}) {
  const text = [food.name, food.name_en, ...(food.synonyms || [])].filter(Boolean).join(' ').toLowerCase();
  if (diet === 'vegetarian' || diet === 'vegan') {
    if (MEAT_CATS.has(food.cat) || NONVEG_RE.test(text)) return { ok: false, why: 'nicht vegetarisch' };
  }
  const animalText = text.replace(PLANT_RE, ' ');
  if (diet === 'vegan' && (ANIMAL_CATS.has(food.cat) || NONVEGAN_RE.test(animalText))) return { ok: false, why: 'nicht vegan' };
  for (const term of allergies) {
    // kurze Stichwörter nur am Wortanfang („ei“ trifft „Eiklar“, nicht „Reis“)
    const hit = term.length >= 4 ? text.includes(term) : new RegExp(`(^|[^a-zäöüß])${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(text);
    if (hit) return { ok: false, why: `Allergie-Stichwort „${term}“` };
    for (const a of ALLERGENS) if (a.re.test(term) && (a.cats.includes(food.cat) || a.words.test(a.cats.includes('Milchprodukte') ? animalText : text))) return { ok: false, why: `Allergie-Stichwort „${term}“` };
  }
  return { ok: true };
}

/** Rezept prüfen: alle Zutaten (Kategorie über Katalog-ID, falls bekannt). */
export function recipeAllowed(recipe, opts, catOf = () => null) {
  for (const ing of recipe.ingredients || []) { const r = foodAllowed({ ...ing.food, cat: ing.food.cat || catOf(ing.food.id) }, opts); if (!r.ok) return r; }
  return foodAllowed({ name: recipe.name }, opts);
}

// ------------------------------------------------------------------ 21: Was esse ich noch?
const MACROS = ['protein', 'carbs', 'fat'];
/** Rest = Ziel − gegessen (nur wo Ziel und Wert bekannt sind). */
export function remainingMacros(goals, t) {
  const out = {};
  for (const k of ['kcal', ...MACROS]) {
    const g = goals?.[k], v = t?.[k]?.value ?? 0;
    out[k] = g > 0 ? round(g - v, 0) : null;
  }
  out.partial = !!t?.kcal?.partial;
  return out;
}

const SKIP_CATS = new Set(['Fette & Öle', 'Saucen & Aufstriche', 'Alkoholische Getränke']);
const SKIP_IDS = new Set(['water', 'coffee', 'tea', 'cola', 'cola_zero', 'energy_drink', 'apple_spritzer', 'flour_wheat', 'sugar', 'garlic', 'onion']);
const isRawStaple = f => /_raw$/.test(f.id || '') || /\(roh\)/.test(f.name || '') && /(Reis|Nudeln|Couscous|Bulgur|Quinoa|Linsen)/.test(f.name || '');

/**
 * Lokale Vorschläge für den Makro-Rest aus Basiskatalog und eigenen Rezepten.
 * Werte = echte Katalog-/Rezeptwerte für die vorgeschlagene Menge.
 */
export function suggestFoods(rem, { foods = [], recipes = [], diet = 'omni', allergies = [], limit = 8 } = {}) {
  if (rem.kcal == null) return { status: 'no_goal', items: [] };
  if (rem.kcal < 60) return { status: 'kcal_reached', items: [] };
  const need = { protein: Math.max(0, rem.protein ?? 0), carbs: Math.max(0, rem.carbs ?? 0), fat: Math.max(0, rem.fat ?? 0) };
  const known = MACROS.filter(k => rem[k] != null);
  const catOf = id => foods.find(f => f.id === id)?.cat || null;
  const cands = [];
  for (const f of foods) {
    if (SKIP_CATS.has(f.cat) || SKIP_IDS.has(f.id) || isRawStaple(f) || f.kcal == null) continue;
    if (!foodAllowed(f, { diet, allergies }).ok) continue;
    const sv = f.servings?.[0];
    cands.push({ kind: 'food', id: f.id, name: f.name, cat: f.cat, unit: f.unit || 'g', base: sv?.g || 100, label: sv?.label || `${f.per || 100} ${f.unit || 'g'}`, snap: snapshot(f), source: f.source || 'Basiskatalog' });
  }
  for (const r of recipes) {
    if (!recipeAllowed(r, { diet, allergies }, catOf).ok) continue;
    const n = recipeNutrition(r);
    if (n.perPortion.kcal == null || !n.finalWeight) continue;
    const snap = { id: `recipe_${r.id}`, name: r.name, per: 100, unit: 'g' };
    for (const nt of NUTRIENTS) snap[nt.k] = n.total[nt.k].value == null ? null : n.total[nt.k].value / n.finalWeight * 100;
    cands.push({ kind: 'recipe', id: r.id, name: r.name, cat: 'Eigenes Rezept', unit: 'g', base: n.portionWeight, label: '1 Portion', snap, source: 'Eigenes Rezept', partial: n.partial });
  }
  // Energieanteile des Rests (P/K/F) – Vorschläge sollen zum Verhältnis passen, nicht nur „viel“ liefern
  const eNeed = { protein: need.protein * 4, carbs: need.carbs * 4, fat: need.fat * 9 };
  const eSum = known.reduce((a, k) => a + eNeed[k], 0);
  const share = Object.fromEntries(MACROS.map(k => [k, known.includes(k) && eSum > 0 ? eNeed[k] / eSum : null]));
  const scored = [];
  for (const c of cands) {
    let amount = c.base, v = scale(c.snap, amount);
    if (!(v.kcal > 0)) continue;
    if (v.kcal > rem.kcal) { const f = rem.kcal / v.kcal; if (f < 0.4) continue; amount = Math.max(5, Math.floor(amount * f / 5) * 5); v = scale(c.snap, amount); }
    const eF = { protein: (v.protein ?? 0) * 4, carbs: (v.carbs ?? 0) * 4, fat: (v.fat ?? 0) * 9 };
    const eT = eF.protein + eF.carbs + eF.fat;
    let sim = 0.5;
    if (eT > 0 && eSum > 0) { let d = 0; for (const k of known) d += Math.abs(share[k] - eF[k] / eT); sim = 1 - d / 2; }
    const use = v.kcal / rem.kcal;
    const fill = use >= 0.25 && use <= 0.8 ? 1 : use < 0.25 ? use / 0.25 : Math.max(0, 1 - (use - 0.8) * 2);
    const protShare = share.protein ?? 0;
    const pd = v.protein != null && v.kcal > 0 ? Math.min(1, v.protein * 4 / v.kcal / 0.35) : 0; // Proteindichte
    const fib = v.fiber != null ? Math.min(1, v.fiber / 8) : 0;
    let over = 0; for (const k of known) if (v[k] != null && v[k] > need[k] * 1.1) over += (v[k] - need[k]) / Math.max(need[k], 15);
    const score = sim * 0.5 + pd * (0.15 + protShare * 0.3) + fill * 0.15 + fib * 0.05 - Math.min(0.4, over * 0.2) - (c.cat === 'Süßes & Snacks' ? 0.12 : 0) + (c.kind === 'recipe' ? 0.05 : 0);
    scored.push({ ...c, amount, vals: v, score: round(score, 3), why: reason(v, need, known) });
  }
  scored.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, 'de'));
  const per = {}, items = [];
  for (const s of scored) { if ((per[s.cat] = (per[s.cat] || 0) + 1) > 2) continue; items.push(s); if (items.length >= limit) break; }
  return { status: 'ok', items };
}
function reason(v, need, known) {
  const parts = [];
  if (known.includes('protein') && need.protein > 10 && v.protein >= Math.min(20, need.protein * 0.4)) parts.push('viel Protein');
  if (known.includes('carbs') && need.carbs > 20 && v.carbs >= Math.min(30, need.carbs * 0.4)) parts.push('füllt Kohlenhydrate');
  if (known.includes('fat') && need.fat > 8 && v.fat >= Math.min(10, need.fat * 0.4)) parts.push('füllt Fett');
  if (known.includes('fat') && need.fat <= 5 && (v.fat ?? 0) <= 3) parts.push('fettarm');
  if (known.includes('carbs') && need.carbs <= 10 && (v.carbs ?? 0) <= 5) parts.push('kohlenhydratarm');
  return parts.join(' · ');
}

// ------------------------------------------------------------------ 23: Wochen-Essensplan
// Vorlagen aus dem Basiskatalog: Zutaten und Mengen sind Vorschläge, Nährwerte werden aus dem Katalog berechnet.
export const MEAL_TEMPLATES = [
  { id: 'tpl_oats_banana', slot: 'breakfast', name: 'Haferflocken mit Milch und Banane', ing: [['oats', 60], ['milk_15', 250], ['banana', 120]] },
  { id: 'tpl_skyr_berries', slot: 'breakfast', name: 'Skyr mit Heidelbeeren und Haferflocken', ing: [['skyr', 250], ['blueberries', 100], ['oats', 30]] },
  { id: 'tpl_eggs_bread', slot: 'breakfast', name: 'Rührei auf Vollkornbrot mit Tomate', ing: [['egg', 120], ['bread_whole', 100], ['tomato', 100]] },
  { id: 'tpl_oats_soy', slot: 'breakfast', name: 'Haferflocken mit Sojadrink, Himbeeren und Chia', ing: [['oats', 60], ['soy_drink', 250], ['raspberries', 100], ['chia', 10]] },
  { id: 'tpl_quark_apple', slot: 'breakfast', name: 'Magerquark mit Apfel und Walnüssen', ing: [['quark_low', 250], ['apple', 150], ['walnuts', 15]] },
  { id: 'tpl_bread_hummus', slot: 'breakfast', name: 'Vollkornbrot mit Hummus und Gurke', ing: [['bread_whole', 100], ['hummus', 50], ['cucumber', 100]] },
  { id: 'tpl_chicken_rice', slot: 'main', name: 'Hähnchen mit Reis und Brokkoli', ing: [['chicken_breast_cooked', 150], ['rice_white_cooked', 200], ['broccoli', 150], ['olive_oil', 5]] },
  { id: 'tpl_salmon_potatoes', slot: 'main', name: 'Lachs mit Kartoffeln und grünen Bohnen', ing: [['salmon', 150], ['potato_boiled', 250], ['green_beans', 150]] },
  { id: 'tpl_lentil_stew', slot: 'main', name: 'Linseneintopf', ing: [['lentil_stew', 400]] },
  { id: 'tpl_tofu_pan', slot: 'main', name: 'Tofu-Gemüse-Pfanne mit Naturreis', ing: [['tofu', 200], ['bell_pepper', 150], ['zucchini', 150], ['rice_brown_cooked', 200], ['rapeseed_oil', 10], ['soy_sauce', 15]] },
  { id: 'tpl_pasta_mozzarella', slot: 'main', name: 'Nudeln mit Tomatensauce und Mozzarella', ing: [['pasta_cooked', 250], ['tomato_sauce', 200], ['mozzarella', 60]] },
  { id: 'tpl_chickpea_spinach', slot: 'main', name: 'Kichererbsen-Spinat-Pfanne mit Reis', ing: [['chickpeas', 200], ['spinach', 100], ['tomato', 150], ['rice_white_cooked', 200], ['rapeseed_oil', 10]] },
  { id: 'tpl_turkey_sweetpotato', slot: 'main', name: 'Pute mit Süßkartoffel und Salat', ing: [['turkey_breast', 150], ['sweet_potato', 250], ['mixed_salad', 100], ['olive_oil', 10]] },
  { id: 'tpl_potato_quark', slot: 'main', name: 'Kartoffeln mit Kräuterquark und Gurke', ing: [['potato_boiled', 300], ['quark_low', 200], ['cucumber', 100]] },
  { id: 'tpl_tuna_salad', slot: 'main', name: 'Thunfisch-Salat mit Vollkornbrot', ing: [['tuna_water', 130], ['mixed_salad', 150], ['corn', 50], ['bread_whole', 80], ['olive_oil', 10]] },
  { id: 'tpl_chili_sin', slot: 'main', name: 'Chili sin Carne mit Reis', ing: [['kidney_beans', 200], ['corn', 80], ['tomato_sauce', 200], ['bell_pepper', 100], ['rice_white_cooked', 150]] },
  { id: 'tpl_apple_almonds', slot: 'snack', name: 'Apfel und Mandeln', ing: [['apple', 150], ['almonds', 20]] },
  { id: 'tpl_banana_pb', slot: 'snack', name: 'Banane mit Erdnussmus', ing: [['banana', 120], ['peanut_butter', 15]] },
  { id: 'tpl_cottage', slot: 'snack', name: 'Körniger Frischkäse mit Gurke', ing: [['cottage_cheese', 200], ['cucumber', 100]] },
  { id: 'tpl_ricecake_hummus', slot: 'snack', name: 'Reiswaffeln mit Hummus', ing: [['rice_cakes', 30], ['hummus', 40]] }
];
export const SLOT_SHARE = { breakfast: 0.25, lunch: 0.35, dinner: 0.3, snack: 0.1 };

/** Vorlage → Rezept-Objekt (1 Portion) mit Katalog-Snapshots; null, wenn eine Zutat im Katalog fehlt. */
export function templateRecipe(tpl, foodById) {
  const ingredients = [];
  for (const [id, g] of tpl.ing) { const f = foodById(id); if (!f) return null; ingredients.push({ food: { ...snapshot(f), cat: f.cat }, amount: g }); }
  return { id: tpl.id, name: tpl.name, portions: 1, final_weight_g: null, ingredients, template: true };
}

/** Portionen so wählen, dass die Mahlzeit nahe am Kalorienanteil liegt (0,5er-Schritte, 0,5–2). */
export function portionsFor(perPortionKcal, targetKcal) {
  if (!(perPortionKcal > 0) || !(targetKcal > 0)) return 1;
  return Math.min(2, Math.max(0.5, Math.round(targetKcal / perPortionKcal * 2) / 2));
}

/**
 * Deterministischer Wochenplan aus eigenen Rezepten (Mittag/Abend) und Katalog-Vorlagen.
 * opts: { start, kcalFor: date → kcal|null, recipes, foodById, diet, allergies, slots }
 */
export function planWeek({ start, kcalFor = () => null, recipes = [], foodById, diet = 'omni', allergies = [], slots = ['breakfast', 'lunch', 'dinner'] }) {
  const opts = { diet, allergies };
  const catOf = id => foodById(id)?.cat || null;
  const tplR = MEAL_TEMPLATES.map(t => ({ t, r: templateRecipe(t, foodById) })).filter(x => x.r && recipeAllowed(x.r, opts, catOf).ok);
  const own = recipes.filter(r => (r.ingredients || []).length && recipeAllowed(r, opts, catOf).ok).map(r => ({ kind: 'recipe', recipe: r }));
  const pools = {
    breakfast: tplR.filter(x => x.t.slot === 'breakfast').map(x => ({ kind: 'template', recipe: x.r })),
    main: [...own, ...tplR.filter(x => x.t.slot === 'main').map(x => ({ kind: 'template', recipe: x.r }))],
    snack: tplR.filter(x => x.t.slot === 'snack').map(x => ({ kind: 'template', recipe: x.r }))
  };
  const used = {}; let mainIdx = 0;
  const days = [];
  for (let i = 0; i < 7; i++) {
    const date = addDays(start, i), kcal = kcalFor(date);
    const meals = [];
    // Tagesziel schrittweise verteilen: spätere Mahlzeiten gleichen Rundungen der früheren aus
    let usedK = 0, shareLeft = slots.reduce((a, s) => a + (SLOT_SHARE[s] || 0), 0) || 1;
    for (const slot of slots) {
      const key = slot === 'lunch' || slot === 'dinner' ? 'main' : slot;
      const pool = pools[key]; if (!pool.length) continue;
      let pick;
      if (key === 'main') { pick = pool[(mainIdx + Math.floor(mainIdx / pool.length)) % pool.length]; mainIdx++; }
      else { used[key] = (used[key] ?? -1) + 1; pick = pool[used[key] % pool.length]; }
      const n = recipeNutrition(pick.recipe), sh = SLOT_SHARE[slot] || 0;
      const target = kcal ? Math.max(0, kcal - usedK) * sh / shareLeft : null;
      const m = mealEntry(slot, pick.kind, pick.recipe, portionsFor(n.perPortion.kcal, target));
      usedK += m.nut.kcal || 0; shareLeft = Math.max(0.0001, shareLeft - sh);
      meals.push(m);
    }
    days.push({ date, meals });
  }
  return { version: WEEKLY_VERSION, start, source: 'local', days, counts: { own: own.length, templates: tplR.length } };
}

export function mealEntry(slot, kind, recipe, portions) {
  const n = recipeNutrition(recipe);
  const nut = {};
  for (const k of ['kcal', ...MACROS]) nut[k] = n.perPortion[k] == null ? null : round(n.perPortion[k] * portions, 0);
  // „≥“ nur, wenn bei den angezeigten Werten (kcal/Makros) etwas fehlt
  return { slot, kind, name: recipe.name, portions, nut, partial: ['kcal', ...MACROS].some(k => n.total[k].partial), recipe };
}

/** Einträge eines Plans für shoppingList(): Portionen je Rezept summiert. */
export function planShoppingItems(plan) {
  const map = new Map();
  for (const d of plan?.days || []) for (const m of d.meals || []) {
    if (!m.recipe?.ingredients?.length) continue;
    const k = m.recipe.id || m.name;
    const cur = map.get(k) || { recipe: m.recipe, portions: 0 };
    cur.portions += m.portions * (m.recipe.portions || 1);
    map.set(k, cur);
  }
  return [...map.values()];
}

/** KI-Zutatenliste (Name + g) auf den Basiskatalog abbilden. find: name → Lebensmittel|null. Nicht gefundene bleiben ohne Nährwerte (unbekannt, nie 0). */
export function mapIngredients(list, find) {
  return (list || []).slice(0, 20).map(x => {
    const name = String(x?.name || '').slice(0, 80).trim(); const g = Number(x?.grams ?? x?.g);
    const amount = g > 0 && g < 3000 ? round(g, 0) : 100;
    const f = name ? find(name) : null;
    if (f) return { food: { ...snapshot(f), cat: f.cat }, amount, mapped: true, asked: name };
    const s = { id: `ai_${name.toLowerCase().replace(/[^a-z0-9äöüß]+/g, '_').slice(0, 40)}`, name, per: 100, unit: 'g', source: 'KI (nicht im Katalog)' };
    for (const n of NUTRIENTS) s[n.k] = null;
    return { food: s, amount, mapped: false, asked: name };
  }).filter(x => x.asked);
}
