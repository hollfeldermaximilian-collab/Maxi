"use client";
import { Segmented } from "@/components/ui/Segmented";
import { Select } from "@/components/ui/Select";

import { useUniverses } from "./hooks";

export const PERIOD_OPTIONS = [
  { value: "1d", label: "1T" },
  { value: "1w", label: "1W" },
  { value: "1m", label: "1M" },
  { value: "ytd", label: "YTD" },
] as const;

export const WEIGHT_OPTIONS = [
  { value: "market_cap", label: "Marktkap." },
  { value: "turnover", label: "Umsatz" },
  { value: "equal", label: "Gleich" },
] as const;

export function UniverseSelect({ value, onChange, allowAll = true, label = "Universum" }: {
  value: string;
  onChange: (v: string) => void;
  allowAll?: boolean;
  label?: string;
}) {
  const q = useUniverses();
  const items = q.data?.items ?? ["DAX", "MDAX", "EURO STOXX 50", "S&P 500", "NASDAQ 100"];
  const options = [...(allowAll ? [{ value: "alle", label: "Alle Aktien" }] : []), ...items.map((u) => ({ value: u, label: u }))];
  return (
    <label className="inline-flex items-center gap-2 text-xs text-muted">
      <span className="sr-only sm:not-sr-only">{label}</span>
      <Select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} options={options} className="w-40" />
    </label>
  );
}

export function PeriodSwitch({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return <Segmented ariaLabel="Zeitraum" options={[...PERIOD_OPTIONS]} value={value} onChange={onChange} />;
}

export function WeightSwitch({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return <Segmented ariaLabel="Gewichtung der Kachelgröße" options={[...WEIGHT_OPTIONS]} value={value} onChange={onChange} />;
}
