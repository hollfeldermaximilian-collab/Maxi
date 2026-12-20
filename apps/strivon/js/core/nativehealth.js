// Apple Health in der iOS-App: Antwort des nativen Plugins (StrivonNative.healthLesen) → Anfrage an POST /konto/health.
// Reine Logik ohne DOM (getestet in tests/native.test.mjs). Nichts wird erfunden: fehlende oder unplausible Werte
// fallen weg; der Server prüft Grenzen zusätzlich (health.py, FIELDS).

/** Feld im Plugin bzw. in der Anfrage → Feld der App (wie im Kurzbefehl-Assistenten) und erlaubter Bereich. */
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
