/**
 * Reine Live-Logik der Oberfläche (ohne React, testbar):
 * - effectiveFreshness: Aktualität im Browser weiter altern lassen (zwischen zwei Ereignissen kann ein
 *   „Live“-Kurs sonst nie zu „Verzögert“/„Veraltet“ werden). Spiegelt die Server-Regeln
 *   (mi.data.freshness: Live ≤ 2 min, Verzögerung + 10 min Gnadenfrist).
 * - fmtAgo: „vor 3 s“, „vor 2 Min.“ …
 * - flashOf: Richtung der Kursänderung für das kurze Aufleuchten.
 */
import type { Freshness, FreshnessStatus } from "./types/core";

export const LIVE_MAX_AGE_S = 120;
export const STALE_GRACE_S = 600;

const LABELS: Record<FreshnessStatus, string> = {
  live: "Live",
  verzoegert: "Verzögert",
  schluss: "Schlusskurs",
  veraltet: "Veraltet",
  keine_quelle: "Keine Quelle",
  demo: "Demo-Daten",
  nicht_lizenziert: "Nur mit lizenzierter Datenquelle verfügbar",
};

export function ageSeconds(eventTime: string | null | undefined, nowMs: number): number | null {
  if (!eventTime) return null;
  const t = Date.parse(eventTime);
  if (Number.isNaN(t)) return null;
  return Math.max(0, Math.floor((nowMs - t) / 1000));
}

/**
 * Aktualität zum Zeitpunkt `nowMs`. Herabgestuft wird nur bei offenem Markt (live/verzoegert);
 * Schlusskurse, Demo, fehlende Quelle/Lizenz bleiben, wie der Server sie bewertet hat.
 */
export function effectiveFreshness(f: Freshness | null | undefined, nowMs: number): Freshness | null {
  if (!f) return null;
  const age = ageSeconds(f.event_time, nowMs);
  if (age === null) return f;
  let status = f.status;
  const delay = (f.delay_minutes ?? 0) * 60;
  if (status === "live") {
    if (age > STALE_GRACE_S) status = "veraltet";
    else if (age > LIVE_MAX_AGE_S) status = "verzoegert";
  } else if (status === "verzoegert") {
    if (age > delay + STALE_GRACE_S) status = "veraltet";
  }
  if (status === f.status && age === f.age_seconds) return f;
  return { ...f, status, label: status === f.status ? f.label : LABELS[status], age_seconds: age };
}

export function fmtAgo(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds)) return "";
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `vor ${s} s`;
  if (s < 3600) return `vor ${Math.floor(s / 60)} Min.`;
  if (s < 86400) return `vor ${Math.floor(s / 3600)} Std.`;
  return `vor ${Math.floor(s / 86400)} Tg.`;
}

export function flashOf(prev: number | null | undefined, next: number | null | undefined): "up" | "down" | null {
  if (prev == null || next == null || !Number.isFinite(prev) || !Number.isFinite(next) || prev === next) return null;
  return next > prev ? "up" : "down";
}

/** Kurs für diesen Betrachter gesperrt (fehlende Anzeigelizenz): Werte nie anzeigen oder ersetzen. */
export function isRestricted(q: { restricted?: boolean; freshness?: { status?: string } | null } | null | undefined): boolean {
  return !!q && (q.restricted === true || q.freshness?.status === "nicht_lizenziert");
}
