// Apple-Health-Export (export.xml aus „Alle Gesundheitsdaten exportieren“) stückweise lesen.
// Die Datei kann mehrere GB groß sein: Der Parser bekommt Text in Stücken (feed), merkt sich nur
// Tagessummen und Trainings und verwirft alles andere sofort. Keine Schätzungen: was fehlt, bleibt leer.
//
//   const p = createHealthParser();  p.feed(textChunk) …  const r = p.end();
//   r.workouts: [{sport, art, start, end, duration_sec, distance_m, stats, route, source}]
//   r.days: {'2024-05-01': {steps, sleep_min, rhr, hrv, weight, body_fat_pct, vo2max}}

/** Apple-Trainingsart → STRIVON-Sportart (run/bike/walk/hike/swim/row/strength/hiit/yoga/other). */
export function hkSport(type) {
  const t = String(type || '').replace('HKWorkoutActivityType', '');
  if (/^Running/.test(t)) return 'run';
  if (/^(Cycling|HandCycling)/.test(t)) return 'bike';
  if (/^(Walking|WheelchairWalkPace)/.test(t)) return 'walk';
  if (/^(Hiking|Climbing)/.test(t)) return 'hike';
  if (/^(Swimming|SwimBikeRun)/.test(t)) return t === 'SwimBikeRun' ? 'other' : 'swim';
  if (/^(Rowing|Paddle)/.test(t)) return 'row';
  if (/^(TraditionalStrengthTraining|FunctionalStrengthTraining|CoreTraining)/.test(t)) return 'strength';
  if (/^(HighIntensityIntervalTraining|CrossTraining|MixedCardio|JumpRope|Kickboxing|Boxing)/.test(t)) return 'hiit';
  if (/^(Yoga|Pilates|MindAndBody|Flexibility|Cooldown|Barre|TaiChi|PreparationAndRecovery)/.test(t)) return 'yoga';
  return 'other';
}

/** Deutsche Bezeichnung für die häufigsten Apple-Trainingsarten (für den Titel). */
const HK_NAME = {
  Running: 'Laufen', Cycling: 'Radfahren', Walking: 'Gehen', Hiking: 'Wandern', Swimming: 'Schwimmen', Rowing: 'Rudern',
  TraditionalStrengthTraining: 'Krafttraining', FunctionalStrengthTraining: 'Funktionelles Krafttraining', CoreTraining: 'Core-Training',
  HighIntensityIntervalTraining: 'HIIT', CrossTraining: 'Cross-Training', MixedCardio: 'Gemischtes Cardio', Yoga: 'Yoga', Pilates: 'Pilates',
  Elliptical: 'Crosstrainer', StairClimbing: 'Treppensteigen', Cooldown: 'Cooldown', Flexibility: 'Beweglichkeit', Dance: 'Tanzen',
  Soccer: 'Fußball', Basketball: 'Basketball', Tennis: 'Tennis', Climbing: 'Klettern', JumpRope: 'Seilspringen', Boxing: 'Boxen',
  Other: 'Training'
};
export function hkName(type) {
  const t = String(type || '').replace('HKWorkoutActivityType', '');
  return HK_NAME[t] || t.replace(/([a-z])([A-Z])/g, '$1 $2') || 'Training';
}

/** "2024-05-01 07:30:00 +0200" → Millisekunden (UTC). */
export function hkTime(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})(?:\s*([+-])(\d{2}):?(\d{2}))?/.exec(s || '');
  if (!m) return null;
  const base = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
  if (!m[7]) return base;
  const off = (+m[8] * 60 + +m[9]) * 60000 * (m[7] === '-' ? 1 : -1);
  return base + off;
}
/** Lokales Kalenderdatum, wie es im Export steht (Ortszeit der Aufzeichnung). */
const hkDay = s => (s && s.length >= 10 ? s.slice(0, 10) : null);

const ATTR = /([\w:]+)="([^"]*)"/g;
function attrs(s) {
  const o = {};
  ATTR.lastIndex = 0;
  let m;
  while ((m = ATTR.exec(s))) o[m[1]] = m[2].indexOf('&') >= 0 ? unescapeXml(m[2]) : m[2];
  return o;
}
function unescapeXml(s) {
  return s.replace(/&(lt|gt|amp|quot|apos|#\d+|#x[0-9a-f]+);/gi, (_, e) => {
    if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
    return { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" }[e.toLowerCase()];
  });
}
function attrOf(s, name) { // schnell ein einzelnes Attribut lesen, ohne alle zu zerlegen
  const i = s.indexOf(` ${name}="`);
  if (i < 0) return null;
  const a = i + name.length + 3, b = s.indexOf('"', a);
  return b < 0 ? null : s.slice(a, b);
}

// Nur diese Typen werden gelesen; alles andere (Herzfrequenz-Einzelwerte, EKG …) wird übersprungen
const Q = {
  HKQuantityTypeIdentifierStepCount: 'steps',
  HKQuantityTypeIdentifierRestingHeartRate: 'rhr',
  HKQuantityTypeIdentifierHeartRateVariabilitySDNN: 'hrv',
  HKQuantityTypeIdentifierBodyMass: 'weight',
  HKQuantityTypeIdentifierBodyFatPercentage: 'body_fat_pct',
  HKQuantityTypeIdentifierVO2Max: 'vo2max',
  HKCategoryTypeIdentifierSleepAnalysis: 'sleep'
};
const ASLEEP = /SleepAnalysisAsleep/; // AsleepUnspecified, AsleepCore, AsleepDeep, AsleepREM (ältere Exporte: Asleep)
const LIMITS = { steps: [0, 150000], sleep_min: [30, 1200], rhr: [25, 150], hrv: [5, 300], weight: [25, 400], body_fat_pct: [3, 70], vo2max: [10, 95] };
// Ein vollständiges Start-Tag (Attributwerte in Anführungszeichen dürfen ">" enthalten)
const TAG = /<(\/?)(Record|Workout|WorkoutStatistics|FileReference|MetadataEntry)\b((?:[^>"']|"[^"]*"|'[^']*')*)>/g;

export function createHealthParser({ blockSize = 512 * 1024 } = {}) {
  let buf = '';
  const stepSrc = new Map();   // day → Map(source → sum)
  const sleepSrc = new Map();  // night(day) → Map(source → minutes)
  const last = new Map();      // `${key}|${day}` → {t, v} (letzter Wert des Tages)
  const hrv = new Map();       // day → [sum, n]
  const workouts = [];
  let cur = null;              // offenes <Workout>
  let records = 0, skipped = 0, minDay = null, maxDay = null, exportDate = null;
  const seenDay = d => { if (!d) return; if (!minDay || d < minDay) minDay = d; if (!maxDay || d > maxDay) maxDay = d; };

  function onRecord(a) {
    const type = attrOf(a, 'type');
    const key = Q[type];
    records++;
    if (!key) { skipped++; return; }
    const at = attrs(a);
    if (key === 'sleep') {
      if (!ASLEEP.test(at.value || '')) return;
      const s = hkTime(at.startDate), e = hkTime(at.endDate);
      if (s == null || e == null || e <= s || e - s > 16 * 3600000) return;
      const night = hkDay(at.endDate); seenDay(night);
      const src = at.sourceName || '?';
      let m = sleepSrc.get(night); if (!m) sleepSrc.set(night, (m = new Map()));
      m.set(src, (m.get(src) || 0) + (e - s) / 60000);
      return;
    }
    let v = Number(at.value);
    if (!Number.isFinite(v)) return;
    const day = hkDay(at.startDate); seenDay(day);
    if (key === 'steps') {
      const src = at.sourceName || '?';
      let m = stepSrc.get(day); if (!m) stepSrc.set(day, (m = new Map()));
      m.set(src, (m.get(src) || 0) + v);
      return;
    }
    if (key === 'weight' && /lb/i.test(at.unit || '')) v *= 0.45359237;
    if (key === 'body_fat_pct' && v <= 1) v *= 100;
    if (key === 'hrv') { const h = hrv.get(day) || [0, 0]; h[0] += v; h[1]++; hrv.set(day, h); return; }
    const t = hkTime(at.startDate) ?? 0;
    const k = `${key}|${day}`, prev = last.get(k);
    if (!prev || t >= prev.t) last.set(k, { t, v });
  }

  function onWorkoutStart(a) {
    const at = attrs(a);
    const start = hkTime(at.startDate), end = hkTime(at.endDate);
    let dur = Number(at.duration);
    if (Number.isFinite(dur)) dur = /min/.test(at.durationUnit || 'min') ? dur * 60 : /^h/.test(at.durationUnit || '') ? dur * 3600 : dur;
    else dur = start != null && end != null ? (end - start) / 1000 : null;
    let dist = Number(at.totalDistance);
    dist = Number.isFinite(dist) && dist > 0 ? toMeters(dist, at.totalDistanceUnit) : null;
    const kcal = Number(at.totalEnergyBurned);
    cur = {
      type: at.workoutActivityType, sport: hkSport(at.workoutActivityType), art: hkName(at.workoutActivityType),
      start, end, day: hkDay(at.startDate), duration_sec: dur != null ? Math.round(dur) : null, distance_m: dist,
      stats: { kcal: Number.isFinite(kcal) && kcal > 0 ? Math.round(kcal) : null, avg_hr: null, max_hr: null, elev_gain_m: null },
      route: null, source: at.sourceName || null
    };
  }
  function onWorkoutEnd() {
    if (!cur) return;
    const w = cur; cur = null;
    if (w.start == null || !(w.duration_sec >= 60) || w.duration_sec > 24 * 3600) return;
    seenDay(w.day);
    if (w.distance_m != null) w.distance_m = Math.round(w.distance_m);
    for (const k of Object.keys(w.stats)) if (w.stats[k] == null) delete w.stats[k];
    workouts.push(w);
  }

  function process(text) {
    TAG.lastIndex = 0;
    let m;
    while ((m = TAG.exec(text))) {
      const close = m[1] === '/', name = m[2], a = m[3];
      const selfClose = a.endsWith('/');
      if (name === 'Record') { if (!close) onRecord(a); continue; }
      if (name === 'Workout') {
        if (close) { onWorkoutEnd(); continue; }
        onWorkoutStart(a);
        if (selfClose) onWorkoutEnd();
        continue;
      }
      if (!cur || close) continue;
      if (name === 'WorkoutStatistics') {
        const at = attrs(a), t = at.type || '';
        if (/Distance/.test(t) && cur.distance_m == null) { const s = Number(at.sum); if (s > 0) cur.distance_m = toMeters(s, at.unit); }
        else if (/HeartRate$/.test(t)) {
          const av = Number(at.average), mx = Number(at.maximum);
          if (av > 0) cur.stats.avg_hr = Math.round(av);
          if (mx > 0) cur.stats.max_hr = Math.round(mx);
        } else if (/ActiveEnergyBurned/.test(t) && cur.stats.kcal == null) { const s = Number(at.sum); if (s > 0) cur.stats.kcal = Math.round(/kJ/i.test(at.unit || '') ? s / 4.184 : s); }
      } else if (name === 'FileReference') {
        const path = attrs(a).path; if (path && /\.gpx$/i.test(path)) cur.route = path.replace(/^\//, '');
      } else if (name === 'MetadataEntry') {
        const at = attrs(a);
        if (at.key === 'HKElevationAscended') { const v = parseFloat(at.value); if (v > 0) cur.stats.elev_gain_m = Math.round(/cm/.test(at.value) ? v / 100 : v); }
      }
    }
    if (exportDate == null) { const e = /<ExportDate value="([^"]+)"/.exec(text); if (e) exportDate = e[1]; }
  }

  return {
    /** Nächstes Textstück. Unvollständige Tags am Ende werden für das nächste Stück aufgehoben. */
    feed(chunk) {
      buf += chunk;
      if (buf.length < blockSize) return; // in größeren Blöcken arbeiten
      const cut = buf.lastIndexOf('<');
      if (cut <= 0) return;
      process(buf.slice(0, cut));
      buf = buf.slice(cut);
    },
    end() {
      if (buf) process(buf);
      buf = '';
      onWorkoutEnd();
      const days = {};
      const put = (d, k, v) => {
        const [lo, hi] = LIMITS[k] || [-Infinity, Infinity];
        if (v == null || !Number.isFinite(v) || v < lo || v > hi) return;
        (days[d] ||= {})[k] = v;
      };
      // Mehrere Quellen (iPhone + Uhr) zählen dieselben Schritte/den selben Schlaf: die größte Quelle zählt
      for (const [d, m] of stepSrc) put(d, 'steps', Math.round(Math.max(...m.values())));
      for (const [d, m] of sleepSrc) put(d, 'sleep_min', Math.round(Math.max(...m.values())));
      for (const [k, { v }] of last) {
        const [key, d] = k.split('|');
        put(d, key, key === 'rhr' ? Math.round(v) : Math.round(v * 10) / 10);
      }
      for (const [d, [s, n]] of hrv) put(d, 'hrv', Math.round(s / n));
      workouts.sort((a, b) => a.start - b.start);
      return { workouts, days, records, skipped, range: minDay ? { from: minDay, to: maxDay } : null, exportDate };
    }
  };
}

function toMeters(v, unit) {
  const u = String(unit || 'km').toLowerCase();
  if (u === 'm') return v;
  if (u === 'mi') return v * 1609.344;
  if (u === 'yd') return v * 0.9144;
  if (u === 'ft') return v * 0.3048;
  return v * 1000;
}
