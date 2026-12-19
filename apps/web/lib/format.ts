/**
 * Formatierung im deutschen Zahlen- und Datumsformat (Vertrag §6).
 * Alle Funktionen geben "–" für null/undefined/NaN zurück.
 * Prozentwerte werden in Prozentpunkten übergeben (1.5 = 1,5 %).
 */

export const DASH = "–";
const LOCALE = "de-DE";

type Num = number | null | undefined;

function bad(v: unknown): v is null | undefined {
  return v === null || v === undefined || (typeof v === "number" && !Number.isFinite(v));
}

const nfCache = new Map<string, Intl.NumberFormat>();
function nf(opts: Intl.NumberFormatOptions): Intl.NumberFormat {
  const key = JSON.stringify(opts);
  let f = nfCache.get(key);
  if (!f) {
    f = new Intl.NumberFormat(LOCALE, opts);
    nfCache.set(key, f);
  }
  return f;
}

/** Zahl mit fester oder automatischer Nachkommastellenzahl. */
export function fmtNumber(v: Num, digits?: number): string {
  if (bad(v)) return DASH;
  if (digits === undefined) return nf({ maximumFractionDigits: Math.abs(v) >= 100 ? 2 : Math.abs(v) >= 1 ? 2 : 4 }).format(v);
  return nf({ minimumFractionDigits: digits, maximumFractionDigits: digits }).format(v);
}

function priceDigits(v: number): number {
  const a = Math.abs(v);
  if (a === 0) return 2;
  if (a < 0.01) return 6;
  if (a < 1) return 4;
  return 2;
}

/** Kurs; mit Währung als Währungsbetrag (z. B. "187,20 €"). */
export function fmtPrice(v: Num, currency?: string | null, digits?: number): string {
  if (bad(v)) return DASH;
  const d = digits ?? priceDigits(v);
  if (currency && /^[A-Z]{3}$/.test(currency)) {
    try {
      return nf({ style: "currency", currency, minimumFractionDigits: d, maximumFractionDigits: d }).format(v);
    } catch {
      /* unbekannte Währung */
    }
  }
  return nf({ minimumFractionDigits: d, maximumFractionDigits: d }).format(v) + (currency ? ` ${currency}` : "");
}

/** Prozent (v in Prozentpunkten). signed=true → "+1,23 %". */
export function fmtPct(v: Num, digits = 2, signed = true): string {
  if (bad(v)) return DASH;
  return (
    nf({ minimumFractionDigits: digits, maximumFractionDigits: digits, signDisplay: signed ? "exceptZero" : "auto" }).format(v) +
    " %"
  );
}

/** Zahl mit Vorzeichen ("+12,30" / "−4,10"). */
export function fmtSigned(v: Num, digits = 2): string {
  if (bad(v)) return DASH;
  return nf({ minimumFractionDigits: digits, maximumFractionDigits: digits, signDisplay: "exceptZero" }).format(v);
}

/** Geldbetrag; Dezimal-Strings ("1234.56") werden ohne Gleitkommaverlust formatiert. */
export function fmtMoney(v: number | string | null | undefined, currency = "EUR", digits = 2): string {
  if (v === null || v === undefined || v === "") return DASH;
  if (typeof v === "number" && !Number.isFinite(v)) return DASH;
  if (typeof v === "string" && !/^-?\d+(\.\d+)?$/.test(v.trim())) return DASH;
  const f = nf({ style: "currency", currency, minimumFractionDigits: digits, maximumFractionDigits: digits });
  // Intl akzeptiert Dezimal-Strings exakt (Intl.NumberFormat v3)
  return f.format(v as unknown as number);
}

/** Kompakte Darstellung großer Zahlen ("1,2 Mrd."). */
export function fmtCompact(v: Num, digits = 1): string {
  if (bad(v)) return DASH;
  return nf({ notation: "compact", compactDisplay: "short", maximumFractionDigits: digits }).format(v);
}

function toDate(iso: string | number | Date | null | undefined): Date | null {
  if (iso === null || iso === undefined || iso === "") return null;
  const d = iso instanceof Date ? iso : typeof iso === "number" ? new Date(iso * (iso < 1e12 ? 1000 : 1)) : new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
}

const dtCache = new Map<string, Intl.DateTimeFormat>();
function dtf(opts: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = JSON.stringify(opts);
  let f = dtCache.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat(LOCALE, opts);
    dtCache.set(key, f);
  }
  return f;
}

/** "18.12.2026" (reine Datumsstrings YYYY-MM-DD werden ohne Zeitzonenverschiebung angezeigt). */
export function fmtDate(iso: string | number | Date | null | undefined): string {
  if (typeof iso === "string" && /^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    const [y, m, d] = iso.split("-");
    return `${d}.${m}.${y}`;
  }
  const d = toDate(iso);
  return d ? dtf({ day: "2-digit", month: "2-digit", year: "numeric" }).format(d) : DASH;
}

/** "18.12.2026, 14:05" (Ortszeit des Browsers). */
export function fmtDateTime(iso: string | number | Date | null | undefined): string {
  const d = toDate(iso);
  return d ? dtf({ day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(d) : DASH;
}

/** "14:05" */
export function fmtTime(iso: string | number | Date | null | undefined, seconds = false): string {
  const d = toDate(iso);
  return d ? dtf({ hour: "2-digit", minute: "2-digit", ...(seconds ? { second: "2-digit" } : {}) }).format(d) : DASH;
}

const rtf = typeof Intl !== "undefined" ? new Intl.RelativeTimeFormat(LOCALE, { numeric: "auto", style: "short" }) : null;

/** "vor 3 Min." / "in 2 Std." */
export function fmtRelative(iso: string | number | Date | null | undefined, now: Date = new Date()): string {
  const d = toDate(iso);
  if (!d || !rtf) return DASH;
  const diff = (d.getTime() - now.getTime()) / 1000;
  const a = Math.abs(diff);
  if (a < 45) return diff <= 0 ? "gerade eben" : "gleich";
  if (a < 3600) return rtf.format(Math.round(diff / 60), "minute");
  if (a < 86400) return rtf.format(Math.round(diff / 3600), "hour");
  if (a < 86400 * 30) return rtf.format(Math.round(diff / 86400), "day");
  if (a < 86400 * 365) return rtf.format(Math.round(diff / (86400 * 30)), "month");
  return rtf.format(Math.round(diff / (86400 * 365)), "year");
}

/** Alter in Sekunden → "45 s", "3 Min.", "2 Std.", "3 Tg." */
export function fmtAge(seconds: Num): string {
  if (bad(seconds)) return DASH;
  const s = Math.max(0, seconds);
  if (s < 60) return `${Math.round(s)} s`;
  if (s < 3600) return `${Math.round(s / 60)} Min.`;
  if (s < 86400) return `${fmtNumber(s / 3600, s < 36000 ? 1 : 0)} Std.`;
  return `${fmtNumber(s / 86400, s < 864000 ? 1 : 0)} Tg.`;
}

/** Vorzeichen-Ton einer Zahl für Farbe + Symbol. */
export function toneOf(v: Num): "up" | "down" | "flat" | "none" {
  if (bad(v)) return "none";
  return v > 0 ? "up" : v < 0 ? "down" : "flat";
}
