"use client";
import type { ReactNode } from "react";

import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { Tooltip } from "@/components/ui/Tooltip";
import { DASH, fmtCompact, fmtNumber, fmtPct } from "@/lib/format";
import type { EntryStatus, Range, Ratio, SignalStatus } from "@/lib/types/instrument";

export const RANGES: Range[] = ["1D", "1W", "1M", "3M", "6M", "YTD", "1Y", "5Y", "MAX"];

export const ASSET_LABELS: Record<string, string> = {
  stock: "Aktie",
  etf: "ETF",
  fund: "Fonds",
  index: "Index",
  crypto: "Krypto",
  commodity: "Rohstoff",
  fx: "Devisen",
  bond: "Anleihe",
  rate: "Zins",
  volatility: "Volatilität",
};

export const ENTRY_TONE: Record<EntryStatus, BadgeTone> = {
  attraktiv: "positive",
  ruecksetzer_abwarten: "warning",
  bestaetigung_abwarten: "info",
  beobachten: "neutral",
  keine_gelegenheit: "negative",
};

export const SIGNAL_STATUS: Record<SignalStatus, { label: string; tone: BadgeTone; hint: string }> = {
  bestaetigt: { label: "bestätigt", tone: "neutral", hint: "Auf abgeschlossener Kerze nach der Aufwärmphase ermittelt." },
  provisorisch: { label: "provisorisch", tone: "warning", hint: "Kerze läuft noch – Signal kann wieder verschwinden." },
  aufwaermphase: { label: "Aufwärmphase", tone: "info", hint: "Zu wenig Historie, Indikator noch nicht eingeschwungen." },
};

export function EntryBadge({ status, label }: { status: EntryStatus; label: string }) {
  return <Badge tone={ENTRY_TONE[status]}>{label}</Badge>;
}

export function SignalStatusBadge({ status }: { status: SignalStatus }) {
  const s = SIGNAL_STATUS[status];
  return (
    <Tooltip content={s.hint}>
      <Badge tone={s.tone}>{s.label}</Badge>
    </Tooltip>
  );
}

export function Direction({ d }: { d: number }) {
  if (d > 0) return <span className="text-up">bullisch</span>;
  if (d < 0) return <span className="text-down">bärisch</span>;
  return <span className="text-muted">neutral</span>;
}

/** Wert einer Kennzahl je Einheit formatieren. */
export function fmtRatio(r: Ratio | null | undefined): string {
  if (!r || r.value === null || r.value === undefined) return DASH;
  if (r.unit === "%") return fmtPct(r.value, 1, false);
  if (r.unit === "x") return `${fmtNumber(r.value, 1)}×`;
  if (r.unit && r.unit.length === 3) return `${fmtCompact(r.value)} ${r.unit}`;
  return fmtNumber(r.value, 2);
}

export function RatioValue({ r }: { r: Ratio | null | undefined }) {
  if (!r) return <span className="text-faint">{DASH}</span>;
  const hint: ReactNode = [r.note, r.source, r.inputs?.length ? `Basis: ${r.inputs.join(", ")}` : null].filter(Boolean).join(" · ");
  const body = r.value === null ? <span className="text-faint">{DASH}</span> : <span className="tabular-nums">{fmtRatio(r)}</span>;
  return hint ? <Tooltip content={hint}>{body}</Tooltip> : body;
}

/** Dezimalbruch → Prozent für Eingaben (0,085 → 8,5). */
export function toPct(v: number | null | undefined): string {
  return v === null || v === undefined || Number.isNaN(v) ? "" : String(Math.round(v * 10000) / 100);
}

export function fromPct(s: string): number | null {
  const v = Number(s.replace(",", "."));
  return s.trim() === "" || Number.isNaN(v) ? null : v / 100;
}

export function downloadCsv(name: string, header: string[], rows: (string | number | null | undefined)[][]) {
  const esc = (v: string | number | null | undefined) => {
    if (v === null || v === undefined) return "";
    const s = String(v);
    return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = [header, ...rows].map((r) => r.map(esc).join(";")).join("\n");
  const blob = new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name.replace(/[^\w.-]+/g, "_") + ".csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
