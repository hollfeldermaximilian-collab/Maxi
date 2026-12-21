// Apple Health in der iOS-App: Antwort des nativen Plugins (StrivonNative.healthLesen) → Anfrage an POST /konto/health.
// Reine Logik ohne DOM (getestet in tests/native.test.mjs und tests/healthtoday.test.mjs). Nichts wird erfunden: fehlende oder unplausible Werte
// fallen weg; der Server prüft Grenzen zusätzlich (health.py, FIELDS).

/** Feld im Plugin bzw. in der Anfrage → Feld der App und erlaubter Bereich. */
export const HEALTH_FIELDS = {
  schritte: { k: 'steps', min: 0, max: 150000, dec: 0 },
  aktive_energie: { k: 'active_kcal', min: 0, max: 10000, dec: 0 },
  gehstrecke_km: { k: 'distance_km', min: 0, max: 300, dec: 2 },
  schlaf_min: { k: 'sleep_min', min: 0, max: 1440, dec: 0 },
  ruhepuls: { k: 'rhr', min: 25, max: 150, dec: 0 },
  hrv: { k: 'hrv', min: 5, max: 300, dec: 0 },
  gewicht: { k: 'weight', min: 25, max: 400, dec: 1 },
  koerperfett: { k: 'body_fat_pct', min: 3, max: 70, dec: 1 },
  vo2max: { k: 'vo2max', min: 10, max: 90, dec: 1 }
};
export const MAX_TAGE = 14;
export const MAX_TRAININGS = 50;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

const num = (v, { min, max, dec }) => {
  const n = typeof v === 'string' ? Number(v.replace(',', '.')) : v;
  if (typeof n !== 'number' || !Number.isFinite(n) || n < min || n > max) return null;
  const f = 10 ** dec;
  return Math.round(n * f) / f;
};
const iso = v => {
  if (typeof v !== 'string' || v.length > 40) return null;
  const t = Date.parse(v);
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
};

/** {tage:[…], trainings:[…]} vom Plugin → {quelle, tage, trainings} für den Server (oder null, wenn nichts dabei ist). */
export function healthPayload(res, { maxTage = MAX_TAGE } = {}) {
  const byDay = new Map();
  for (const t of Array.isArray(res?.tage) ? res.tage : []) {
    if (!t || !DAY.test(String(t.datum || ''))) continue;
    const out = byDay.get(t.datum) || { datum: t.datum };
    for (const [f, spec] of Object.entries(HEALTH_FIELDS)) {
      const v = num(t[f], spec);
      if (v != null) out[f] = v;
    }
    byDay.set(t.datum, out);
  }
  const tage = [...byDay.values()].filter(d => Object.keys(d).length > 1).sort((a, b) => a.datum.localeCompare(b.datum)).slice(-maxTage);
  const trainings = [];
  for (const w of Array.isArray(res?.trainings) ? res.trainings : []) {
    const start = iso(w?.start), ende = iso(w?.ende);
    if (!start || !ende || Date.parse(ende) <= Date.parse(start)) continue;
    const x = { art: String(w.art || 'Training').slice(0, 60), start, ende };
    const km = num(w.distanz_km, { min: 0, max: 1000, dec: 2 }); if (km != null) x.distanz_km = km;
    const kcal = num(w.kcal, { min: 0, max: 20000, dec: 0 }); if (kcal != null) x.kcal = kcal;
    if (w.quelle) x.quelle = String(w.quelle).slice(0, 80);
    if (w.bundle) x.bundle = String(w.bundle).slice(0, 200);
    trainings.push(x);
  }
  trainings.sort((a, b) => a.start.localeCompare(b.start));
  const tr = trainings.slice(-MAX_TRAININGS);
  if (!tage.length && !tr.length) return null;
  return { quelle: 'ios-app', tage, trainings: tr };
}

/** Welche App-Werte (steps, sleep_min …) stecken in der Anfrage? Für die ehrliche Anzeige „angekommen“. */
export function healthKeys(payload) {
  const keys = new Set();
  for (const d of payload?.tage || []) for (const f of Object.keys(d)) if (HEALTH_FIELDS[f]) keys.add(HEALTH_FIELDS[f].k);
  return [...keys];
}

/** Darf jetzt automatisch abgeglichen werden? (höchstens alle minMs, Standard 30 min) */
export function syncDue(last, now = Date.now(), minMs = 30 * 60e3) {
  const t = typeof last === 'number' ? last : Date.parse(last || '');
  return !Number.isFinite(t) || now - t >= minMs || t > now + 60e3;
}

// ------------------------------------------------------------------ Startseite: heute aus Apple Health
const DAUER_ZIEL = 480; // 8 Std.
const clamp01 = x => Math.max(0, Math.min(1, x));
const sd = xs => { const m = xs.reduce((a, b) => a + b, 0) / xs.length; return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / xs.length); };
const min = (v, hi = 1440) => num(v, { min: 0, max: hi, dec: 0 });

/** Lokaler Kalendertag JJJJ-MM-TT (wie die Tage im Plugin). */
export function localDay(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * Schlafindex 0–100: eine eigene, einfache STRIVON-Schätzung – kein medizinischer Wert.
 * Teile (fehlende Teile fallen weg, die Gewichte werden auf die vorhandenen verteilt):
 *  · Dauer (50 %): 8 Std. = voll; darunter linear bis 3 Std. = 0; über 10 Std. leicht abgewertet.
 *  · Tief- und REM-Schlaf (25 %): Anteil an den erkannten Phasen, 40 % = voll – nur wenn Phasen
 *    mindestens die Hälfte der Schlafzeit abdecken (sonst zu unsicher).
 *  · Regelmäßigkeit (25 %): Streuung der Einschlafzeit über bis zu 7 Nächte (mind. 3): 0 min = voll, ≥ 90 min = 0.
 * tage: Tage aus healthLesen (Schlaf zählt zum Tag des Aufwachens); tag: die Nacht, die bewertet wird.
 * → {wert, dauer, phasen, regel} mit den Teilwerten 0–1 (bzw. null) oder null ohne Schlaf in dieser Nacht.
 */
export function sleepIndex(tage, tag) {
  const list = (Array.isArray(tage) ? tage : []).filter(t => t && DAY.test(String(t.datum || '')) && String(t.datum) <= tag)
    .sort((a, b) => a.datum.localeCompare(b.datum));
  const t = list.find(x => x.datum === tag);
  const dauerMin = min(t?.schlaf_min);
  if (!dauerMin) return null;
  const dauer = dauerMin <= 600 ? clamp01((dauerMin - 180) / (DAUER_ZIEL - 180)) : Math.max(0.6, 1 - (dauerMin - 600) / 300);
  const kern = min(t.schlaf_kern_min), tief = min(t.schlaf_tief_min), rem = min(t.schlaf_rem_min);
  const phasenMin = (kern || 0) + (tief || 0) + (rem || 0);
  const phasen = phasenMin >= dauerMin / 2 ? clamp01(((tief || 0) + (rem || 0)) / phasenMin / 0.4) : null;
  const beginne = list.slice(-7).map(x => num(x.schlaf_beginn_min, { min: -720, max: 840, dec: 0 })).filter(v => v != null);
  const streuung = beginne.length >= 3 ? sd(beginne) : null;
  const regel = streuung == null ? null : clamp01(1 - streuung / 90);
  const teile = [[dauer, 0.5], [phasen, 0.25], [regel, 0.25]].filter(([v]) => v != null);
  const w = teile.reduce((a, [, g]) => a + g, 0);
  return {
    wert: Math.round(100 * teile.reduce((a, [v, g]) => a + v * g, 0) / w),
    dauer, phasen, regel,
    dauer_min: dauerMin, tief_rem_anteil: phasen == null ? null : Math.round(((tief || 0) + (rem || 0)) / phasenMin * 100) / 100,
    streuung_min: streuung == null ? null : Math.round(streuung), naechte: beginne.length
  };
}

/** Antwort von healthLesen → Werte für die Startseite (heute). Fehlende Werte bleiben null – nichts wird geschätzt. */
export function todayHealth(res, now = new Date()) {
  const tag = localDay(now);
  const tage = Array.isArray(res?.tage) ? res.tage : [];
  const t = tage.find(x => x?.datum === tag) || {};
  const schlaf = min(t.schlaf_min);
  return {
    tag,
    schritte: num(t.schritte, HEALTH_FIELDS.schritte),
    kcal: num(t.aktive_energie, HEALTH_FIELDS.aktive_energie),
    schlaf_min: schlaf || null,
    phasen: schlaf ? { kern: min(t.schlaf_kern_min), tief: min(t.schlaf_tief_min), rem: min(t.schlaf_rem_min), wach: min(t.schlaf_wach_min) } : null,
    index: sleepIndex(tage, tag)
  };
}

/** Quellen in Apple Health (Apps und Geräte) zusammenführen: {name, bundle, zuletzt}, höchstens 40, neueste zuerst. */
export function mergeQuellen(alt, neu, now = new Date()) {
  const by = new Map();
  for (const q of Array.isArray(alt) ? alt : []) if (q?.bundle) by.set(String(q.bundle), { name: String(q.name || '').slice(0, 80), bundle: String(q.bundle).slice(0, 200), zuletzt: q.zuletzt || null });
  for (const q of Array.isArray(neu) ? neu : []) if (q?.bundle) by.set(String(q.bundle), { name: String(q.name || '').slice(0, 80), bundle: String(q.bundle).slice(0, 200), zuletzt: now.toISOString() });
  return [...by.values()].sort((a, b) => String(b.zuletzt || '').localeCompare(String(a.zuletzt || ''))).slice(0, 40);
}
