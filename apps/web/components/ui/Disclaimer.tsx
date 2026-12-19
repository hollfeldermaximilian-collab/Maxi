import { Info } from "lucide-react";
import Link from "next/link";

import { cn } from "@/lib/cn";

const TEXTS = {
  analyse:
    "Keine Anlageberatung. Analysen werden automatisiert erstellt, können fehlerhaft oder unvollständig sein und berücksichtigen nicht Ihre persönliche Situation.",
  prognose:
    "Prognosen sind modellbasierte Spannen und keine Zusagen. Vergangene Entwicklungen sind kein verlässlicher Indikator für künftige Ergebnisse. Ein Score ist keine Erfolgswahrscheinlichkeit.",
  steuer:
    "Steuerliche Schätzung, keine Steuerberatung. Maßgeblich sind die Abrechnungen Ihres Kreditinstituts und Ihre Steuerberatung.",
  backtest:
    "Backtests sind hypothetisch, beruhen auf Modellannahmen und können Verzerrungen enthalten (z. B. Survivorship Bias). Sie garantieren keine künftigen Ergebnisse.",
} as const;

export function Disclaimer({ kind = "analyse", className }: { kind?: keyof typeof TEXTS; className?: string }) {
  return (
    <p className={cn("flex items-start gap-1.5 text-xs leading-relaxed text-faint", className)}>
      <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />
      <span>
        {TEXTS[kind]}{" "}
        <Link href="/rechtliches/risikohinweise" className="underline underline-offset-2 hover:text-muted">
          Risikohinweise
        </Link>
      </span>
    </p>
  );
}
