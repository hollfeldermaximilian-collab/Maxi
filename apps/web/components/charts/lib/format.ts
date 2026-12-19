/** Zahlen-/Datumsformatierung de-DE für Diagramme ("–" für fehlende Werte). */

export const DASH = "–";

export type FormatPreset = "number" | "integer" | "price" | "pct" | "pctSigned" | "ratio" | "ratioSigned" | "compact";
export type FormatSpec = FormatPreset | ((v: number) => string);

const nf = new Map<string, Intl.NumberFormat>();
function numberFormat(min: number, max: number, signed = false, extra: Intl.NumberFormatOptions = {}): Intl.NumberFormat {
  const key = `${min}|${max}|${signed}|${JSON.stringify(extra)}`;
  let f = nf.get(key);
  if (!f) {
    f = new Intl.NumberFormat("de-DE", {
      minimumFractionDigits: min,
      maximumFractionDigits: max,
      signDisplay: signed ? "exceptZero" : "auto",
      ...extra,
    });
    nf.set(key, f);
  }
  return f;
}

const ok = (v: number | null | undefined): v is number => typeof v === "number" && Number.isFinite(v);

export function fmtNum(v: number | null | undefined, digits = 2): string {
  return ok(v) ? numberFormat(digits, digits).format(v) : DASH;
}

/** Preis: Nachkommastellen nach Größenordnung (z. B. 25.464,88 · 0,0123). */
export function fmtPrice(v: number | null | undefined, digits?: number): string {
  if (!ok(v)) return DASH;
  const a = Math.abs(v);
  const d = digits ?? (a >= 1000 ? 2 : a >= 1 ? 2 : a >= 0.01 ? 4 : 6);
  return numberFormat(d, d).format(v);
}

/** Prozentpunkte: 1.234 → "1,23 %" (signed → "+1,23 %"). */
export function fmtPct(v: number | null | undefined, digits = 2, signed = false): string {
  return ok(v) ? `${numberFormat(digits, digits, signed).format(v)} %` : DASH;
}

/** Anteil: 0.0123 → "1,23 %". */
export function fmtRatio(v: number | null | undefined, digits = 2, signed = false): string {
  return ok(v) ? fmtPct(v * 100, digits, signed) : DASH;
}

/** Kompakt: 1.234.567 → "1,23 Mio." */
export function fmtCompact(v: number | null | undefined, digits = 2): string {
  if (!ok(v)) return DASH;
  const a = Math.abs(v);
  const units: [number, string][] = [
    [1e12, "Bio."],
    [1e9, "Mrd."],
    [1e6, "Mio."],
    [1e3, "Tsd."],
  ];
  for (const [n, u] of units) if (a >= n) return `${numberFormat(0, digits).format(v / n)} ${u}`;
  return numberFormat(0, digits).format(v);
}

export function resolveFormat(spec: FormatSpec | undefined, fallback: FormatPreset = "number"): (v: number | null | undefined) => string {
  const s = spec ?? fallback;
  if (typeof s === "function") return (v) => (ok(v) ? s(v) : DASH);
  switch (s) {
    case "integer":
      return (v) => (ok(v) ? numberFormat(0, 0).format(v) : DASH);
    case "price":
      return (v) => fmtPrice(v);
    case "pct":
      return (v) => fmtPct(v, 2, false);
    case "pctSigned":
      return (v) => fmtPct(v, 2, true);
    case "ratio":
      return (v) => fmtRatio(v, 2, false);
    case "ratioSigned":
      return (v) => fmtRatio(v, 2, true);
    case "compact":
      return (v) => fmtCompact(v);
    default:
      return (v) => (ok(v) ? numberFormat(0, Math.abs(v) >= 100 ? 1 : 2).format(v) : DASH);
  }
}

/** Kurzform für Achsenticks: kompakt ab 10.000, sonst ganzzahlig/1 Nachkommastelle. */
export function fmtTick(v: number, step: number): string {
  const a = Math.abs(v);
  if (a >= 10_000) return fmtCompact(v, 1);
  const digits = step >= 1 ? 0 : step >= 0.1 ? 1 : step >= 0.01 ? 2 : 3;
  return numberFormat(digits, digits).format(v);
}

const dtf = new Map<string, Intl.DateTimeFormat>();
function dateFormat(opts: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = JSON.stringify(opts);
  let f = dtf.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat("de-DE", opts);
    dtf.set(key, f);
  }
  return f;
}

/** Datum aus Unix-Sekunden; `utc` für Tagesdaten (vermeidet Datumssprung durch Zeitzone). */
export function fmtDateSec(sec: number, utc = true): string {
  return dateFormat({ day: "2-digit", month: "2-digit", year: "numeric", ...(utc ? { timeZone: "UTC" } : {}) }).format(
    new Date(sec * 1000),
  );
}

export function fmtDateTimeSec(sec: number): string {
  return dateFormat({ day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(
    new Date(sec * 1000),
  );
}

export function fmtTickDate(d: Date, granularity: "year" | "month" | "day" | "time", utc = true): string {
  const tz = utc ? { timeZone: "UTC" } : {};
  switch (granularity) {
    case "year":
      return dateFormat({ year: "numeric", ...tz }).format(d);
    case "month":
      return dateFormat({ month: "short", year: "2-digit", ...tz }).format(d);
    case "day":
      return dateFormat({ day: "numeric", month: "short", ...tz }).format(d);
    default:
      return dateFormat({ hour: "2-digit", minute: "2-digit" }).format(d);
  }
}
