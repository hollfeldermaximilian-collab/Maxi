import { Shield, ShieldAlert, ShieldCheck, ShieldQuestion } from "lucide-react";

import { cn } from "@/lib/cn";

export type CredibilityLabel = "hoch" | "mittel" | "niedrig" | "unbekannt";

const META: Record<CredibilityLabel, { cls: string; Icon: typeof Shield }> = {
  hoch: { cls: "text-up", Icon: ShieldCheck },
  mittel: { cls: "text-muted", Icon: Shield },
  niedrig: { cls: "text-warn", Icon: ShieldAlert },
  unbekannt: { cls: "text-faint", Icon: ShieldQuestion },
};

export function credibilityLabelFor(score: number | null | undefined): CredibilityLabel {
  if (score === null || score === undefined || !Number.isFinite(score)) return "unbekannt";
  if (score >= 70) return "hoch";
  if (score >= 40) return "mittel";
  return "niedrig";
}

const HINT = "Seriosität ist eine Einordnung, kein Wahrheitsurteil";

/** Seriositätseinordnung (Text + Symbol, nicht nur Farbe) – auch bei ausgeblendeten Quellen sichtbar. */
export function CredibilityBadge({
  score,
  label,
  compact = false,
  className,
}: {
  score: number | null;
  label?: CredibilityLabel | string | null;
  compact?: boolean;
  className?: string;
}) {
  const key: CredibilityLabel = label && label in META ? (label as CredibilityLabel) : credibilityLabelFor(score);
  const m = META[key];
  const scoreText = score !== null && score !== undefined && Number.isFinite(score) ? ` ${Math.round(score)}/100` : "";
  const text = `Seriosität ${key}${scoreText}`;
  return (
    <span className={cn("inline-flex items-center gap-1 text-xs", m.cls, className)} title={`${text} – ${HINT}`} aria-label={`${text}. ${HINT}`}>
      <m.Icon className="size-3.5 shrink-0" aria-hidden />
      {compact ? null : (
        <span aria-hidden>
          Seriosität {key}
          {scoreText ? <span className="num ml-1 text-faint">{Math.round(score as number)}</span> : null}
        </span>
      )}
    </span>
  );
}
