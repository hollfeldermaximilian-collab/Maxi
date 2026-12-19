"use client";
import { cn } from "@/lib/cn";
import { fmtPrice } from "@/lib/format";
import { useFlash } from "@/lib/stream";

/**
 * Kurs mit kurzem Aufleuchten bei Änderung (grün steigend, rot fallend; ohne Bewegung bei
 * „Bewegung reduzieren“). Zeigt „–“, wenn kein Wert vorliegt – nie einen Ersatzwert.
 */
export function LivePrice({ value, currency, className }: { value: number | null | undefined; currency?: string | null; className?: string }) {
  const flash = useFlash(value);
  return (
    <span
      data-flash={flash ?? undefined}
      className={cn(
        "-mx-1 rounded px-1 tabular-nums transition-colors duration-700 motion-reduce:transition-none",
        flash === "up" && "bg-up-soft text-up duration-0",
        flash === "down" && "bg-down-soft text-down duration-0",
        className,
      )}
    >
      {fmtPrice(value, currency ?? undefined)}
    </span>
  );
}
