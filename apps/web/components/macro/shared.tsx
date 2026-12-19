"use client";
/** Gemeinsame Bausteine des Bereichs Wirtschaft/Kalender/Berichte (F-MACRO). */
import type { ReactNode } from "react";

import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { DASH, fmtDate, fmtDateTime, fmtNumber, fmtPct } from "@/lib/format";
import type { Source } from "@/components/ui/SourceList";
import type { ReportSource } from "@/lib/types/macro";

export const STATUS_LABEL: Record<string, { label: string; tone: BadgeTone }> = {
  ok: { label: "aktuell", tone: "positive" },
  keine_daten: { label: "keine Daten", tone: "neutral" },
  fehler: { label: "Abruffehler", tone: "negative" },
  nicht_verfuegbar: { label: "nicht verfügbar", tone: "warning" },
  veraltet: { label: "veraltet", tone: "warning" },
  nicht_lizenziert: { label: "ohne Lizenz", tone: "neutral" },
};

export function StatusBadge({ status }: { status: string | null | undefined }) {
  const s = STATUS_LABEL[status ?? ""] ?? { label: status ?? DASH, tone: "neutral" as BadgeTone };
  return <Badge tone={s.tone}>{s.label}</Badge>;
}

export const REGIME_TONE: Record<string, BadgeTone> = {
  bulle: "positive",
  erholung: "positive",
  seitwaerts: "neutral",
  baer: "negative",
  blase: "warning",
  rezession: "negative",
  liquiditaetsstress: "negative",
  inflation: "warning",
  deflation: "warning",
  unbestimmt: "neutral",
};

export const SENTIMENT_BANDS = [
  { from: 0, to: 25, label: "Extreme Angst", tone: "negative" as const },
  { from: 25, to: 45, label: "Angst", tone: "warning" as const },
  { from: 45, to: 55, label: "Neutral", tone: "neutral" as const },
  { from: 55, to: 75, label: "Gier", tone: "warning" as const },
  { from: 75, to: 100, label: "Extreme Gier", tone: "positive" as const },
];

/** Anteil (0..1) → "42 %". */
export function fmtShare(v: number | null | undefined, digits = 0): string {
  if (v === null || v === undefined || Number.isNaN(v)) return DASH;
  return fmtPct(v * 100, digits, false);
}

export function fmtMacro(v: number | null | undefined, unit?: string | null, digits = 2): string {
  if (v === null || v === undefined) return DASH;
  const n = fmtNumber(v, digits);
  if (!unit) return n;
  if (unit.startsWith("%")) return `${n} %`;
  return `${n} ${unit}`;
}

export const FREQ_LABEL: Record<string, string> = { d: "täglich", w: "wöchentlich", m: "monatlich", q: "quartalsweise" };

export function periodLabel(refDate: string | null | undefined, freq: string | undefined): string {
  if (!refDate) return DASH;
  const [y, m] = refDate.split("-");
  if (freq === "m") return `${m}/${y}`;
  if (freq === "q") return `Q${Math.floor((Number(m) - 1) / 3) + 1}/${y}`;
  return fmtDate(refDate);
}

/** Zelle eines Berichtsabschnitts formatieren (Anteile → Prozent). */
export function fmtCell(v: unknown, format: string): ReactNode {
  if (v === null || v === undefined || v === "") return <span className="text-faint">{DASH}</span>;
  if (typeof v === "boolean") return v ? <Badge tone="info">ja</Badge> : <span className="text-muted">nein</span>;
  switch (format) {
    case "pct":
      return typeof v === "number" ? <span className="num">{fmtPct(v * 100, 2)}</span> : String(v);
    case "number":
      return typeof v === "number" ? <span className="num">{fmtNumber(v, Math.abs(v) >= 1000 ? 0 : 2)}</span> : String(v);
    case "date":
      return fmtDate(String(v));
    case "datetime":
      return fmtDateTime(String(v));
    case "badge":
      return <Badge tone={badgeTone(String(v))}>{String(v)}</Badge>;
    default:
      return String(v);
  }
}

function badgeTone(v: string): BadgeTone {
  if (["positiv", "neu", "ok", "hoch", "ausgewertet"].includes(v)) return "positive";
  if (["negativ", "entfernt", "fehler", "kritisch", "niedrig"].includes(v)) return "negative";
  if (["Meinung", "Gerücht", "verschoben", "mittel", "keine_daten", "veraltet"].includes(v)) return "warning";
  return "neutral";
}

/** Berichtsquellen → SourceList-Einträge (Seriosität bleibt sichtbar, Links nur auf Wunsch). */
export function toSources(list: ReportSource[]): Source[] {
  return list.map((s) => ({
    label: s.label ?? s.id,
    url: s.url ?? null,
    as_of: s.published_at ?? s.as_of ?? null,
    kind: s.info ?? null,
    credibility: s.credibility_score ?? null,
    credibility_label: s.credibility_label ?? null,
  }));
}

export function localDateISO(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

export const TIMEZONES = ["Europe/Berlin", "Europe/London", "America/New_York", "Asia/Tokyo", "UTC"];
