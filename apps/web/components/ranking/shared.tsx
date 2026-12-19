"use client";
/** Gemeinsame Bausteine des Bereichs Ranking & Ideen (F-RANKING). */
import { ArrowDown, ArrowUp, Lock, Minus, Sparkles } from "lucide-react";

import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { DASH, fmtNumber } from "@/lib/format";
import {
  HORIZON_LABELS,
  IDEA_STATUS_LABELS,
  PREDICTION_STATUS_LABELS,
  type Horizon,
  type IdeaStatus,
  type ListKind,
  type PredictionStatus,
} from "@/lib/types/ranking";

export const LIST_ORDER: ListKind[] = [
  "top10",
  "tag",
  "woche",
  "langfrist",
  "value",
  "growth",
  "dividende",
  "qualitaet",
  "turnaround",
  "defensiv",
  "etf",
  "spekulativ",
  "verschlechterung",
];

export const LIST_LABELS: Record<ListKind, string> = {
  top10: "Top 10",
  tag: "Tageschancen",
  woche: "Wochenchancen",
  langfrist: "Langfristig",
  value: "Value",
  growth: "Wachstum",
  dividende: "Dividende",
  qualitaet: "Qualität",
  turnaround: "Turnaround",
  defensiv: "Defensiv",
  etf: "ETFs/Fonds",
  spekulativ: "Spekulativ",
  verschlechterung: "Verschlechterung",
};

export const HORIZON_OPTIONS = (Object.keys(HORIZON_LABELS) as Horizon[]).map((h) => ({ value: h, label: HORIZON_LABELS[h] }));

const STATUS_TONE: Record<IdeaStatus, BadgeTone> = {
  aktiv: "positive",
  in_pruefung: "warning",
  zurueckgezogen: "neutral",
  abgelaufen: "neutral",
};

export function IdeaStatusBadge({ status }: { status: IdeaStatus }) {
  return <Badge tone={STATUS_TONE[status] ?? "neutral"}>{IDEA_STATUS_LABELS[status] ?? status}</Badge>;
}

const PRED_TONE: Record<PredictionStatus, BadgeTone> = { offen: "info", treffer: "positive", fehler: "negative", neutral: "neutral" };

export function PredictionStatusBadge({ status }: { status: PredictionStatus }) {
  return <Badge tone={PRED_TONE[status] ?? "neutral"}>{PREDICTION_STATUS_LABELS[status] ?? status}</Badge>;
}

/** Rangänderung gegenüber der vorherigen Rangliste. */
export function RankChange({ rank, prev }: { rank: number; prev: number | null }) {
  if (prev === null || prev === undefined) {
    return (
      <span className="inline-flex items-center gap-0.5 text-xs text-accent" title="neu in der Liste">
        <Sparkles className="size-3" aria-hidden />
        neu
      </span>
    );
  }
  if (prev === rank) {
    return (
      <span className="inline-flex items-center text-xs text-faint" title="unverändert">
        <Minus className="size-3" aria-hidden />
        <span className="sr-only">unverändert</span>
      </span>
    );
  }
  const up = prev > rank;
  return (
    <span className={`num inline-flex items-center gap-0.5 text-xs ${up ? "text-up" : "text-down"}`} title={`vorher Rang ${prev}`}>
      {up ? <ArrowUp className="size-3" aria-hidden /> : <ArrowDown className="size-3" aria-hidden />}
      {Math.abs(prev - rank)}
      <span className="sr-only">{up ? "Plätze gestiegen" : "Plätze gefallen"}</span>
    </span>
  );
}

/** 0..1 als Prozent ohne Vorzeichen. */
export function pct01(v: number | null | undefined, digits = 0): string {
  if (v === null || v === undefined || Number.isNaN(v)) return DASH;
  return `${fmtNumber(v * 100, digits)} %`;
}

export function num(v: number | null | undefined, digits = 1): string {
  if (v === null || v === undefined || Number.isNaN(v)) return DASH;
  return fmtNumber(v, digits);
}

/** Risiko 0..100 (höher = riskanter) als Ton. */
export function riskTone(risk: number | null | undefined): BadgeTone {
  if (risk === null || risk === undefined) return "neutral";
  if (risk >= 70) return "negative";
  if (risk >= 45) return "warning";
  return "positive";
}

export function RiskBadge({ risk }: { risk: number | null | undefined }) {
  const label = risk === null || risk === undefined ? "unbekannt" : risk >= 70 ? "hoch" : risk >= 45 ? "mittel" : "niedrig";
  return (
    <Badge tone={riskTone(risk)} title="Separates Risikomaß (0–100), nicht Teil des Scores">
      Risiko {label}
      {risk !== null && risk !== undefined ? <span className="num ml-1">{fmtNumber(risk, 0)}</span> : null}
    </Badge>
  );
}

export function LockedNotice({ reason, lastValid }: { reason: string | null; lastValid?: { as_of: string } | null }) {
  return (
    <div role="status" className="flex items-start gap-2 rounded-md border border-warn/40 bg-warn-soft px-3 py-2 text-sm text-warn">
      <Lock className="mt-0.5 size-4 shrink-0" aria-hidden />
      <div>
        <p className="font-medium">Rangliste gesperrt</p>
        <p className="text-xs">{reason ?? "Kritische Datenveraltung"}</p>
        {lastValid ? <p className="text-xs">Letzte gültige Rangliste vom {new Date(lastValid.as_of).toLocaleString("de-DE")}.</p> : null}
      </div>
    </div>
  );
}

/** Kurzer, wiederkehrender Hinweis: Score ≠ Wahrscheinlichkeit. */
export function ScoreHint({ className }: { className?: string }) {
  return (
    <p className={`text-xs text-faint ${className ?? ""}`}>
      Der Score ist eine regelbasierte Einordnung (0–100) und keine Erfolgswahrscheinlichkeit. Risiko und Konfidenz werden getrennt ausgewiesen.
    </p>
  );
}
