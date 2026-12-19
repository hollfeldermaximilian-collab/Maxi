import { fmtPct, fmtSigned, toneOf } from "@/lib/format";
import { cn } from "@/lib/cn";

/** Veränderung mit Farbe UND Symbol/Vorzeichen (Farbe nie allein). */
export function Change({
  value,
  kind = "pct",
  digits = 2,
  className,
}: {
  value: number | null | undefined;
  kind?: "pct" | "abs";
  digits?: number;
  className?: string;
}) {
  const tone = toneOf(value);
  if (tone === "none") return <span className={cn("num text-faint", className)}>–</span>;
  const text = kind === "pct" ? fmtPct(value, digits) : fmtSigned(value, digits);
  const symbol = tone === "up" ? "▲" : tone === "down" ? "▼" : "■";
  const label = `${tone === "up" ? "Anstieg" : tone === "down" ? "Rückgang" : "Unverändert"} ${text}`;
  return (
    <span
      className={cn(
        "num inline-flex items-center gap-1",
        tone === "up" && "text-up",
        tone === "down" && "text-down",
        tone === "flat" && "text-muted",
        className,
      )}
      aria-label={label}
    >
      <span aria-hidden className="text-[0.7em] leading-none">
        {symbol}
      </span>
      <span aria-hidden>{text}</span>
    </span>
  );
}
