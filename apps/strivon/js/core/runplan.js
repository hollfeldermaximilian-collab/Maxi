// Lauf-Ziel-Planer: Ziel (Distanz, optional Zielzeit, Datum) + aktueller Stand → Prognose,
// Tempobereiche, Wochenplan mit vorsichtiger Steigerung, Machbarkeit und Fortschritt.
// Eigenes Modell, reine Logik ohne DOM. Alle Zeiten sind Schätzungen, keine Messungen.
import { addDays, daysBetween, startOfWeek, weekdayMon0, parseLocalDate } from './util.js';

export const RUNPLAN_VERSION = 'runplan-1.0';
export const RIEGEL_K = 1.06;
export const DISTANCES = [
  { km: 5, label: '5 km' }, { km: 10, label: '10 km' }, { km: 21.0975, label: 'Halbmarathon' }, { km: 42.195, label: 'Marathon' }
];
const RUN_SPORTS = new Set(['run']);

// ------------------------------------------------------------------ Zeiten
/** „50“ (min), „49:30“, „1:45:00“, „1h45“ → Sekunden; ungültig → null. */
export function parseTime(s) {
  const t = String(s ?? '').trim().toLowerCase().replace(',', '.');
  if (!t) return null;
  let m = t.match(/^(\d+)\s*h\s*(\d{1,2})?\s*(?:m(?:in)?)?$/);
  if (m) return Number(m[1]) * 3600 + Number(m[2] || 0) * 60;
  m = t.match(/^(\d+):(\d{1,2}):(\d{1,2})$/);
  if (m) return Number(m[3]) < 60 && Number(m[2]) < 60 ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : null;
  m = t.match(/^(\d+):(\d{1,2})$/);
  if (m) return Number(m[2]) < 60 ? Number(m[1]) * 60 + Number(m[2]) : null;
  m = t.match(/^(\d+(?:\.\d+)?)\s*(?:min)?$/);
  if (m) return Math.round(Number(m[1]) * 60);
  return null;
}
/** Sekunden → „49:30“ oder „1:45:00“ */
export function fmtTime(sec) {
  if (sec == null || !Number.isFinite(sec)) return '–';
  const s = Math.round(sec); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), r = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${m}:${String(r).padStart(2, '0')}`;
}
/** Sekunden pro km → „5:00“ */
export function fmtPaceSec(spk) {
  if (!spk || !Number.isFinite(spk)) return '–';
  let m = Math.floor(spk / 60), s = Math.round(spk % 60);
  if (s === 60) { m++; s = 0; }
  return `${m}:${String(s).padStart(2, '0')}`;
}
export function distanceLabel(km) {
  const d = DISTANCES.find(x => Math.abs(x.km - km) < 0.05);
  return d ? d.label : `${String(Math.round(km * 10) / 10).replace('.', ',')} km`;
}

// ------------------------------------------------------------------ Prognose (Riegel)
/** Riegel: t2 = t1 · (d2/d1)^1.06. Für Distanzen weit weg von der Referenz ungenauer. */
export function riegel(t1, d1, d2, k = RIEGEL_K) {
  if (!(t1 > 0 && d1 > 0 && d2 > 0)) return null;
  return t1 * Math.pow(d2 / d1, k);
}
/** Distanz (km), die man mit dieser Form in `sec` Sekunden schaffen würde (Umkehrung). */
function distanceFor(sec, ref, k = RIEGEL_K) {
  return ref.km * Math.pow(sec / ref.sec, 1 / k);
}
/** Verlässlichkeit: je weiter Referenz- und Zieldistanz auseinander, desto unsicherer. */
export function predictionSpread(refKm, goalKm) {
  const f = Math.max(refKm, goalKm) / Math.min(refKm, goalKm);
  return f <= 2.2 ? 0.03 : f <= 4.5 ? 0.05 : 0.08;
}

// ------------------------------------------------------------------ Aktueller Stand aus Aktivitäten
/**
 * Läufe der letzten 8 Wochen → Referenzleistung (stärkster Lauf ab 3 km, umgerechnet auf 10 km),
 * Wochenumfang (Ø der letzten 4 Wochen), längster Lauf, Läufe pro Woche. null ohne Laufdaten.
 */
export function fitnessFromActivities(acts, today) {
  const since8 = addDays(today, -56), since4 = addDays(today, -28);
  const runs = (acts || []).filter(a => RUN_SPORTS.has(a.sport) && a.date && a.date >= since8 && a.date <= today && a.distance_m > 0);
  if (!runs.length) return null;
  let ref = null;
  for (const a of runs) {
    if (!(a.duration_sec > 0) || a.distance_m < 3000) continue;
    const km = a.distance_m / 1000;
    const pace = a.duration_sec / km;
    if (pace < 150 || pace > 900) continue; // unplausibel (GPS-Fehler, Gehen)
    const eq10 = riegel(a.duration_sec, km, 10);
    if (!ref || eq10 < ref.eq10) ref = { km: Math.round(km * 100) / 100, sec: Math.round(a.duration_sec), date: a.date, id: a.id, eq10 };
  }
  const last4 = runs.filter(a => a.date >= since4);
  const weekly_km = Math.round(last4.reduce((s, a) => s + a.distance_m, 0) / 1000 / 4 * 10) / 10;
  const long_km = Math.round(Math.max(0, ...last4.map(a => a.distance_m / 1000)) * 10) / 10;
  if (ref) delete ref.eq10;
  return { source: 'activities', ref, weekly_km, long_km, runs_per_week: Math.round(last4.length / 4 * 10) / 10, n: runs.length };
}

// ------------------------------------------------------------------ Tempobereiche
/**
 * Tempobereiche aus einer Referenzleistung (Riegel) bzw. ohne Referenz nur nach Gefühl (RPE).
 * Rückgabe: { easy, threshold, interval, race } je { lo, hi } in s/km (lo = schneller) + Beschreibung.
 */
export function paceZones(ref, goalKm, targetSec = null) {
  const feel = {
    easy: { name: 'Locker', rpe: 'RPE 3–4', feel: 'Unterhaltung in ganzen Sätzen möglich' },
    threshold: { name: 'Schwelle / Tempo', rpe: 'RPE 6–7', feel: 'angenehm hart, nur kurze Sätze' },
    interval: { name: 'Intervall', rpe: 'RPE 8', feel: 'hart, nur einzelne Worte' },
    race: { name: 'Wettkampf', rpe: 'Zieltempo', feel: 'Tempo für deine Zieldistanz' }
  };
  if (!ref) {
    const z = Object.fromEntries(Object.entries(feel).map(([k, v]) => [k, { ...v, lo: null, hi: null }]));
    if (targetSec) z.race = { ...z.race, lo: targetSec / goalKm, hi: targetSec / goalKm };
    return { zones: z, basis: 'feel' };
  }
  const pace = km => riegel(ref.sec, ref.km, km) / km;
  const thrKm = distanceFor(3600, ref); // ~ Tempo, das man etwa eine Stunde halten könnte
  const thr = 3600 / thrKm;
  const z = {
    easy: { ...feel.easy, lo: thr * 1.18, hi: thr * 1.35 },
    threshold: { ...feel.threshold, lo: thr * 0.98, hi: thr * 1.03 },
    interval: { ...feel.interval, lo: pace(3), hi: pace(5) },
    race: { ...feel.race, lo: targetSec ? targetSec / goalKm : pace(goalKm), hi: targetSec ? targetSec / goalKm : pace(goalKm) }
  };
  return { zones: z, basis: 'riegel' };
}

// ------------------------------------------------------------------ Machbarkeit
const BUCKETS = [
  { max: 5.5, key: '5k', minWeeks: 4, goodWeeks: 8, longNeed: 5, longCap: 10, peak: 30, perRun: 9 },
  { max: 11, key: '10k', minWeeks: 6, goodWeeks: 10, longNeed: 10, longCap: 16, peak: 40, perRun: 10 },
  { max: 22, key: 'hm', minWeeks: 8, goodWeeks: 12, longNeed: 17, longCap: 21, peak: 50, perRun: 12 },
  { max: 99, key: 'm', minWeeks: 12, goodWeeks: 18, longNeed: 28, longCap: 32, peak: 65, perRun: 15 }
];
export const bucketFor = km => BUCKETS.find(b => km <= b.max) || BUCKETS[BUCKETS.length - 1];

/** Montag, an dem der Plan beginnt: diese Woche (Mo–Do) oder die nächste (Fr–So). */
export function planStartMonday(today) {
  const mon = startOfWeek(today);
  return weekdayMon0(today) >= 4 ? addDays(mon, 7) : mon;
}
/** Wochen bis zum Wettkampf (inkl. Wettkampfwoche), gezählt ab dem Planstart. */
export function weeksUntil(today, raceDate) {
  const n = Math.floor(daysBetween(planStartMonday(today), startOfWeek(raceDate)) / 7) + 1;
  return Math.max(1, n);
}

/** Wie viele Wochen braucht der lange Lauf von a auf b km bei +10 %/Woche, jede 4. Woche Entlastung? */
function weeksToBuild(fromKm, toKm) {
  if (toKm <= fromKm) return 0;
  const build = Math.ceil(Math.log(toKm / Math.max(1, fromKm)) / Math.log(1.1));
  return build + Math.floor(build / 3);
}

/**
 * Ehrliche Einschätzung. level: 'gut' | 'realistisch' | 'ambitioniert' | 'unrealistisch' | 'offen'.
 */
export function feasibility({ goalKm, targetSec = null, weeks, fitness = null, prediction = null }) {
  const b = bucketFor(goalKm);
  const msgs = []; const suggest = {};
  let level = 'realistisch';
  const rank = { gut: 0, realistisch: 1, offen: 1.5, ambitioniert: 2, unrealistisch: 3 };
  const worse = l => { if (rank[l] > rank[level]) level = l; };
  // 1) Zeitraum
  if (weeks < b.minWeeks) { worse('unrealistisch'); msgs.push(`Nur ${weeks} Woche(n) bis zum Termin – für ${distanceLabel(goalKm)} sind mindestens ${b.minWeeks} Wochen Vorbereitung sinnvoll. Der Plan bleibt dann sehr vorsichtig.`); }
  // 2) Grundlage (langer Lauf)
  const startLong = Math.max(fitness?.long_km || 0, (fitness?.weekly_km || 0) * 0.35);
  const taper = b.key === 'm' ? 3 : b.key === 'hm' ? 2 : 1;
  const need = weeksToBuild(Math.max(3, startLong), b.longNeed) + taper;
  if (need > weeks) {
    worse(need > weeks * 1.5 ? 'unrealistisch' : 'ambitioniert');
    msgs.push(`Dein längster Lauf (${startLong ? `${String(Math.round(startLong * 10) / 10).replace('.', ',')} km` : 'bisher keiner erfasst'}) müsste in ${weeks} Wochen auf etwa ${b.longNeed} km wachsen – mit höchstens 10 % mehr pro Woche bräuchte das eher ${need} Wochen.`);
    suggest.weeks = need;
  } else if (startLong >= b.longNeed * 0.7) msgs.push('Deine Grundlage passt gut zur Distanz.');
  // 3) Zielzeit
  if (targetSec && prediction) {
    const gap = prediction / targetSec - 1; // >0: Ziel schneller als aktuelle Prognose
    const realistic = Math.min(0.12, weeks * 0.006), ambitious = Math.min(0.18, weeks * 0.01);
    if (gap <= 0) { msgs.push('Deine Zielzeit liegt im Bereich deiner aktuellen geschätzten Form.'); if (level === 'realistisch' && weeks >= b.goodWeeks) level = 'gut'; }
    else if (gap <= realistic) msgs.push(`Zielzeit ist ${Math.round(gap * 100)} % schneller als deine aktuelle Prognose – mit regelmäßigem Training realistisch.`);
    else if (gap <= ambitious) { worse('ambitioniert'); msgs.push(`Zielzeit ist ${Math.round(gap * 100)} % schneller als deine Prognose – möglich, aber ambitioniert.`); }
    else { worse('unrealistisch'); msgs.push(`Zielzeit ist ${Math.round(gap * 100)} % schneller als deine Prognose. In ${weeks} Wochen ist das kaum zu schaffen.`); }
    if (gap > realistic) suggest.target_sec = Math.round(prediction * (1 - realistic) / 5) * 5;
  } else if (targetSec && !prediction) {
    worse('offen'); msgs.push('Ohne aktuellen Lauf (ab 3 km mit Zeit) lässt sich die Zielzeit nicht einschätzen. Trag einen Lauf ein oder gib eine aktuelle Zeit an.');
  }
  if (level === 'realistisch' && !targetSec && weeks >= b.goodWeeks && need <= weeks) level = 'gut';
  if (need > weeks) {
    const alt = [...BUCKETS].reverse().find(x => x.max < b.max && weeksToBuild(Math.max(3, startLong), x.longNeed) + (x.key === 'm' ? 3 : x.key === 'hm' ? 2 : 1) <= weeks && weeks >= x.minWeeks);
    if (alt) suggest.distance_km = { '5k': 5, '10k': 10, hm: 21.0975 }[alt.key];
  }
  return { level, messages: msgs, suggest, need_weeks: need };
}

// ------------------------------------------------------------------ Wochenplan
const DEFAULT_RUN_DAYS = { 2: [2, 6], 3: [1, 3, 6], 4: [1, 3, 4, 6], 5: [0, 1, 3, 4, 6], 6: [0, 1, 2, 3, 4, 6] };
const r05 = x => Math.max(0, Math.round(x * 2) / 2);

function intervalSet(key, tier) {
  return {
    '5k': ['6× 400 m', '5× 800 m', '5× 1000 m'],
    '10k': ['6× 800 m', '5× 1000 m', '4× 1600 m'],
    hm: ['5× 1 km', '4× 2 km', '3× 3 km'],
    m: ['4× 1 km', '3× 2 km', '3× 3 km']
  }[key][tier];
}
function tempoMin(key, tier) {
  return { '5k': [15, 18, 20], '10k': [15, 20, 25], hm: [20, 25, 35], m: [20, 30, 40] }[key][tier];
}

/**
 * Wochenplan bauen.
 * goal: { distance_km, target_sec?, race_date, days_per_week, weekdays? }
 * fitness: Ergebnis von fitnessFromActivities oder manuell { ref?, weekly_km, long_km }
 */
export function buildRunPlan(goal, fitness, { today, now = new Date().toISOString() } = {}) {
  const goalKm = Number(goal.distance_km);
  const days = Math.max(2, Math.min(6, goal.days_per_week | 0 || 3));
  const b = bucketFor(goalKm);
  const available = weeksUntil(today, goal.race_date);
  const ref = fitness?.ref || null;
  const prediction = ref ? Math.round(riegel(ref.sec, ref.km, goalKm)) : null;
  const zones = paceZones(ref, goalKm, goal.target_sec || null);
  const feas = feasibility({ goalKm, targetSec: goal.target_sec || null, weeks: available, fitness, prediction });
  const beginner = !(fitness?.weekly_km >= 8);
  const novice = !(fitness?.long_km >= 3); // noch kein durchgehender Lauf ab 3 km → Lauf/Geh-Wechsel
  // Sehr früh geplant? Dann beginnt der Plan erst so, dass er nicht unnötig lang wird.
  const maxWeeks = Math.min(40, Math.max(b.goodWeeks + 6, feas.need_weeks + 2));
  const weeks = Math.min(available, maxWeeks);
  const raceMon = startOfWeek(goal.race_date);
  const startMon = available > weeks ? addDays(raceMon, -(weeks - 1) * 7) : (daysBetween(planStartMonday(today), raceMon) < 0 ? startOfWeek(today) : planStartMonday(today));

  // Umfang
  const taperW = b.key === 'm' ? 3 : b.key === 'hm' ? 2 : 1; // Wochen vor der Wettkampfwoche
  const peak = Math.max(days * 3, Math.min(b.peak, days * b.perRun));
  const startVol = Math.min(peak, Math.max(days * 2.5, fitness?.weekly_km || 0, (fitness?.long_km || 0) * 1.4));
  const longShare = days <= 2 ? 0.55 : days === 3 ? 0.45 : days === 4 ? 0.36 : 0.3;
  const seenLong = fitness?.long_km || 0;
  let prevLong = null;

  const wd = Array.isArray(goal.weekdays) && goal.weekdays.length === days ? [...goal.weekdays].sort((a, c) => a - c) : DEFAULT_RUN_DAYS[days];
  const longDay = wd[wd.length - 1];
  const q1Day = wd[wd.length >= 3 ? 1 : 0];
  const q2Day = wd.length >= 5 ? wd[wd.length - 3] : null;
  const raceWd = weekdayMon0(goal.race_date);

  const out = [];
  let build = startVol, buildIdx = 0, peakVol = startVol;
  const buildWeeksTotal = Math.max(1, weeks - 1 - taperW);
  for (let w = 1; w <= weeks; w++) {
    const wStart = addDays(startMon, (w - 1) * 7);
    const isRace = w === weeks;
    const taperIdx = w - (weeks - 1 - taperW); // 1..taperW in Taper-Wochen
    const isTaper = !isRace && taperIdx >= 1;
    const isDeload = !isRace && !isTaper && w % 4 === 0 && w > 1;
    let vol, phase;
    if (isRace) { vol = peakVol * 0.45; phase = 'Wettkampf'; }
    else if (isTaper) { vol = peakVol * ({ 1: [0.7], 2: [0.8, 0.65], 3: [0.85, 0.75, 0.6] }[taperW][taperIdx - 1] || 0.7); phase = 'Taper'; }
    else if (isDeload) { vol = build * 0.75; phase = 'Entlastung'; }
    else {
      if (w > 1) build = Math.min(peak, build * 1.1); // höchstens +10 % pro Woche
      buildIdx++;
      vol = build; peakVol = Math.max(peakVol, build);
      phase = buildIdx <= buildWeeksTotal * 0.4 ? 'Grundlage' : 'Aufbau';
    }
    const tier = Math.min(2, Math.floor((buildIdx / Math.max(1, buildWeeksTotal)) * 3));
    const sessions = [];
    const add = (weekday, kind, title, km, detail, zone) => {
      const date = addDays(wStart, weekday);
      if (date < today) return; // keine Einheiten in der Vergangenheit
      if (date > goal.race_date) return;
      sessions.push({ id: `w${w}-${weekday}`, date, weekday, kind, title, km: km == null ? null : r05(km), detail, zone });
    };

    if (isRace) {
      const before = wd.filter(d => d < raceWd - 1).slice(-Math.max(0, days - 1));
      before.forEach((d, i) => add(d, i === before.length - 1 && before.length > 1 ? 'strides' : 'easy',
        i === before.length - 1 && before.length > 1 ? 'Locker + Steigerungen' : 'Lockerer Lauf',
        Math.min(6, Math.max(3, vol / Math.max(1, before.length) * 0.6)),
        i === before.length - 1 && before.length > 1 ? 'Locker laufen, am Ende 4× 15 s zügig mit voller Erholung' : 'Kurz und locker – Beine frisch halten', 'easy'));
      add(raceWd, 'race', `Wettkampf: ${distanceLabel(goalKm)}`, goalKm, goal.target_sec ? `Ziel ${fmtTime(goal.target_sec)} · gleichmäßig starten, nicht zu schnell` : 'Gleichmäßig starten, nicht zu schnell', 'race');
    } else {
      // Langer Lauf: Anteil am Wochenumfang, nicht unter dem, was du schon läufst, höchstens +10 % zur Vorwoche
      let long = Math.max(vol * longShare, Math.min(seenLong * 0.9, vol * 0.5));
      if (prevLong && !isDeload && !isTaper) long = Math.min(long, prevLong * 1.1);
      if (isDeload || isTaper) long = Math.min(long, (prevLong || long) * 0.8);
      long = Math.min(b.longCap, long);
      if (!isDeload && !isTaper) prevLong = Math.max(prevLong || 0, long);
      const hard = !(beginner && w <= 3);
      const q = (day, second) => {
        if (day == null) return 0;
        if (!hard || isDeload) { const km = vol * 0.18; add(day, 'strides', 'Locker + Steigerungen', km, 'Lockerer Lauf, am Ende 4–6× 15–20 s zügig, dazwischen gehen', 'easy'); return km; }
        const t = isTaper ? Math.max(0, tier - 1) : tier;
        const useTempo = second ? true : w % 2 === 0;
        const km = Math.max(4, vol * (second ? 0.18 : 0.22));
        if (useTempo) add(day, 'tempo', 'Tempodauerlauf', km, `2 km einlaufen, ${tempoMin(b.key, t) - (isTaper ? 5 : 0)} min im Schwellentempo, auslaufen`, 'threshold');
        else add(day, 'intervals', 'Intervalle', km, `2 km einlaufen, ${intervalSet(b.key, t)} im Intervalltempo, je 2 min Trabpause, auslaufen`, b.key === 'hm' || b.key === 'm' ? 'threshold' : 'interval');
        return km;
      };
      let used = 0;
      used += q(q1Day, false);
      if (q2Day != null && !beginner && !isDeload && !isTaper) used += q(q2Day, true);
      const longTitle = b.key === 'm' && phase === 'Aufbau' && tier >= 1 && !isTaper ? 'Langer Lauf mit Zieltempo' : 'Langer Lauf';
      const longDetail = longTitle === 'Langer Lauf mit Zieltempo' ? 'Locker beginnen, die letzten 20–30 min im Wettkampftempo' : 'Ruhig und gleichmäßig – langsamer als dein Wettkampftempo';
      add(longDay, 'long', longTitle, long, longDetail, 'easy');
      used += long;
      const easyDays = wd.filter(d => d !== longDay && d !== q1Day && !(q2Day != null && !beginner && !isDeload && !isTaper && d === q2Day));
      const easyKm = Math.max(2, Math.min(long * 0.85, (vol - used) / Math.max(1, easyDays.length)));
      for (const d of easyDays) add(d, 'easy', novice && w <= 4 ? 'Lauf/Geh-Wechsel' : 'Lockerer Lauf', easyKm, novice && w <= 4 ? 'Abwechselnd 3 min laufen, 1 min gehen – ganz locker' : 'Locker im Gesprächstempo', 'easy');
    }
    sessions.sort((a, c) => a.date.localeCompare(c.date));
    out.push({ n: w, start: wStart, phase, km: r05(sessions.reduce((s, x) => s + (x.km || 0), 0)), sessions });
  }

  return {
    version: RUNPLAN_VERSION, created_at: now,
    goal: { distance_km: goalKm, target_sec: goal.target_sec || null, race_date: goal.race_date, days_per_week: days, weekdays: wd },
    start: startMon < today ? today : startMon, deferred: available > weeks,
    fitness: fitness || null,
    prediction: prediction ? { sec: prediction, spread: predictionSpread(ref.km, goalKm), method: 'Riegel-Formel', ref } : null,
    zones, feasibility: feas, weeks: out,
    rules: ['Umfang steigt höchstens 10 % pro Woche.', 'Jede 4. Woche ist eine Entlastungswoche.', `${taperW === 1 ? 'Die letzte Woche' : `Die letzten ${taperW} Wochen`} vor dem Wettkampf: weniger Umfang (Taper).`, 'Verpasste Einheiten nicht nachholen – einfach mit dem Plan weitermachen.'],
    tips: tipsFor(b.key, novice)
  };
}

export function tipsFor(key, novice) {
  const t = [
    'Locker heißt wirklich locker: Den Großteil der Kilometer so laufen, dass du dich unterhalten könntest.',
    'Zwischen harten Einheiten liegt mindestens ein lockerer Tag oder Ruhetag.',
    'Neue Schuhe, neues Essen oder neue Kleidung nicht erst am Wettkampftag ausprobieren.'
  ];
  if (novice) t.push('Am Anfang sind Gehpausen völlig in Ordnung – sie gehören zum Aufbau.');
  if (key === 'hm' || key === 'm') t.push('Bei langen Läufen über 75 min das Trinken (und ggf. Energie) unterwegs üben.');
  if (key === '5k' || key === '10k') t.push('Vor Intervallen gut einlaufen und ein paar Steigerungen machen.');
  return t;
}

/** Schmerz-Hinweis (keine medizinische Aussage, nur Vorsicht). */
export const PAIN_NOTE = 'Schmerzen, die beim Laufen stärker werden, dich humpeln lassen oder am nächsten Tag noch da sind: Einheit abbrechen, pausieren und ärztlich oder physiotherapeutisch abklären lassen. Der Plan ersetzt keine Beratung.';

// ------------------------------------------------------------------ Plan im Alltag
export function sessionsOn(plan, date) {
  if (!plan?.weeks) return [];
  return plan.weeks.flatMap(w => w.sessions).filter(s => s.date === date);
}
export function nextSession(plan, date) {
  if (!plan?.weeks) return null;
  return plan.weeks.flatMap(w => w.sessions).filter(s => s.date > date).sort((a, b) => a.date.localeCompare(b.date))[0] || null;
}

/**
 * Fortschritt: pro Woche geplante vs. gelaufene km, erledigte Einheiten (Lauf am selben Tag),
 * Quote der fälligen Einheiten, aktuelle Prognose aus neuen Läufen.
 */
export function progressFor(plan, acts, today) {
  if (!plan?.weeks) return null;
  const runs = (acts || []).filter(a => RUN_SPORTS.has(a.sport) && a.date);
  const byDate = new Map();
  for (const a of runs) (byDate.get(a.date) || byDate.set(a.date, []).get(a.date)).push(a);
  let due = 0, done = 0;
  const weeks = plan.weeks.map(w => {
    const end = addDays(w.start, 7);
    const wr = runs.filter(a => a.date >= w.start && a.date < end);
    const sess = w.sessions.map(s => {
      const hit = (byDate.get(s.date) || [])[0] || null;
      const isDue = s.date <= today;
      if (isDue && s.date !== today) { due++; if (hit) done++; }
      else if (s.date === today && hit) { due++; done++; }
      return { id: s.id, date: s.date, done: !!hit, activity_id: hit?.id || null, missed: isDue && s.date < today && !hit };
    });
    return { n: w.n, start: w.start, planned_km: w.km, done_km: Math.round(wr.reduce((x, a) => x + (a.distance_m || 0), 0) / 100) / 10, sessions: sess, current: today >= w.start && today < end };
  });
  const fit = fitnessFromActivities(acts, today);
  const pred = fit?.ref ? Math.round(riegel(fit.ref.sec, fit.ref.km, plan.goal.distance_km)) : null;
  return {
    weeks, due, done, adherence: due ? Math.round(done / due * 100) : null,
    current: weeks.find(w => w.current) || null,
    prediction_now: pred, prediction_start: plan.prediction?.sec || null,
    days_left: daysBetween(today, plan.goal.race_date)
  };
}

/** Kurzer Text für den Plan-Status (für Heute-Karte). */
export function daysLeftText(n) {
  if (n < 0) return 'Wettkampf vorbei';
  if (n === 0) return 'Heute ist Wettkampftag';
  if (n === 1) return 'Morgen ist Wettkampftag';
  if (n < 14) return `noch ${n} Tage`;
  return `noch ${Math.round(n / 7)} Wochen`;
}

export function isValidDate(s) { return /^\d{4}-\d{2}-\d{2}$/.test(s || '') && !Number.isNaN(parseLocalDate(s).getTime()); }
