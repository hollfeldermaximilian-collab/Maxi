// Einheiten: intern immer kg, m, s, ml. Anzeige rundet, Speicherung bleibt präzise (Kap. 49).

export const KG_PER_LB = 0.45359237;
export const M_PER_MI = 1609.344;

export function toKg(v, unit) { return v == null ? null : unit === 'lb' ? v * KG_PER_LB : v; }
export function fromKg(kg, unit) { return kg == null ? null : unit === 'lb' ? kg / KG_PER_LB : kg; }

const nf = {};
export function fmtNum(v, digits = 1, locale = 'de-DE') {
  if (v == null || Number.isNaN(v)) return '–';
  const k = locale + digits;
  nf[k] ||= new Intl.NumberFormat(locale, { maximumFractionDigits: digits, minimumFractionDigits: 0 });
  return nf[k].format(v);
}

export function fmtWeight(kg, unit = 'kg', digits = 1) {
  if (kg == null) return '–';
  return `${fmtNum(fromKg(kg, unit), digits)} ${unit}`;
}

export function fmtDist(m, unit = 'km') {
  if (m == null) return '–';
  return unit === 'mi' ? `${fmtNum(m / M_PER_MI, 2)} mi` : `${fmtNum(m / 1000, 2)} km`;
}

export function fmtDuration(sec, withSeconds = false) {
  if (sec == null || Number.isNaN(sec)) return '–';
  sec = Math.max(0, Math.round(sec));
  const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s = sec % 60;
  if (withSeconds || sec < 600) {
    return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
  }
  return h ? `${h} h ${m} min` : `${m} min`;
}

/** Pace in s/km (oder s/mi) als m:ss */
export function fmtPace(secPerKm, unit = 'km') {
  if (!secPerKm || !Number.isFinite(secPerKm)) return '–';
  const v = unit === 'mi' ? secPerKm * M_PER_MI / 1000 : secPerKm;
  const m = Math.floor(v / 60), s = Math.round(v % 60);
  return `${m}:${String(s === 60 ? 0 : s).padStart(2, '0')}/${unit}`;
}
