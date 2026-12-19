import { cn } from "@/lib/cn";

const LABELS: Record<string, string> = {
  sehr_positiv: "sehr positiv",
  positiv: "positiv",
  neutral: "neutral",
  negativ: "negativ",
  sehr_negativ: "sehr negativ",
};

export function ratingFor(score: number): string {
  if (score >= 85) return "sehr_positiv";
  if (score >= 70) return "positiv";
  if (score >= 50) return "neutral";
  if (score >= 30) return "negativ";
  return "sehr_negativ";
}

/** Score 0–100 mit Klasse (Zahl + Text, Farbe nur ergänzend). */
export function ScoreBadge({ score, rating, className }: { score: number | null | undefined; rating?: string | null; className?: string }) {
  if (score === null || score === undefined || !Number.isFinite(score)) {
    return (
      <span className={cn("inline-flex items-center gap-1.5 text-xs text-faint", className)} title="Kein Score (unzureichende Datenabdeckung)">
        <span className="num rounded border border-line px-1.5 py-0.5">–</span>
        <span>kein Score</span>
      </span>
    );
  }
  const r = rating ?? ratingFor(score);
  const tone =
    r === "sehr_positiv" || r === "positiv"
      ? "text-up border-up/40"
      : r === "neutral"
        ? "text-fg border-line-strong"
        : "text-down border-down/40";
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-xs", className)} aria-label={`Score ${Math.round(score)} von 100, ${LABELS[r] ?? r}`}>
      <span aria-hidden className={cn("num min-w-8 rounded border px-1.5 py-0.5 text-center font-semibold", tone)}>
        {Math.round(score)}
      </span>
      <span aria-hidden className="text-muted">
        {LABELS[r] ?? r}
      </span>
    </span>
  );
}
