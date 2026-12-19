"use client";
/** Gemeinsame Bausteine des Bereichs Alerts/Watchlists (F-ALERTS). */
import { Search, X } from "lucide-react";
import { useId, useState } from "react";

import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { Input } from "@/components/ui/Input";
import { useApi } from "@/lib/api";
import { cn } from "@/lib/cn";
import { fmtNumber, fmtPct, fmtPrice } from "@/lib/format";
import type {
  AlertCategory,
  AlertPriority,
  Channel,
  DeliveryStatus,
  DeliveryView,
  Direction,
  RuleKind,
  RulesMeta,
  RuleView,
} from "@/lib/types/alerts";
import type { SearchItem } from "@/lib/types/core";

export const PRIORITIES: AlertPriority[] = ["niedrig", "normal", "hoch", "kritisch"];
export const PRIORITY_LABEL: Record<AlertPriority, string> = { niedrig: "Niedrig", normal: "Normal", hoch: "Hoch", kritisch: "Kritisch" };
const PRIORITY_TONE: Record<AlertPriority, BadgeTone> = { niedrig: "neutral", normal: "info", hoch: "warning", kritisch: "negative" };
export const CATEGORY_LABEL: Record<AlertCategory, string> = { markt: "Markt", daten: "Daten", system: "System" };
const CATEGORY_TONE: Record<AlertCategory, BadgeTone> = { markt: "neutral", daten: "warning", system: "info" };
export const CHANNEL_LABEL: Record<Channel, string> = { intern: "Intern", email: "E-Mail", push: "Push" };
export const DELIVERY_LABEL: Record<DeliveryStatus, string> = { offen: "offen", gesendet: "gesendet", fehler: "Fehler", unterdrueckt: "unterdrückt" };
const DELIVERY_TONE: Record<DeliveryStatus, BadgeTone> = { offen: "info", gesendet: "positive", fehler: "negative", unterdrueckt: "neutral" };

export const RULE_KIND_ORDER: RuleKind[] = [
  "price_cross",
  "pct_move",
  "volume_spike",
  "news",
  "score_change",
  "technical_signal",
  "earnings_reminder",
  "data_quality",
];

export function directionLabel(kind: RuleKind, d: Direction | null | undefined): string {
  const dir = d ?? "both";
  if (kind === "price_cross") return { above: "steigt auf/über", below: "fällt auf/unter", both: "kreuzt" }[dir];
  if (kind === "pct_move") return { above: "Anstieg", below: "Rückgang", both: "Anstieg oder Rückgang" }[dir];
  if (kind === "score_change") return { above: "Verbesserung", below: "Verschlechterung", both: "beide Richtungen" }[dir];
  if (kind === "technical_signal") return { above: "nur bullisch", below: "nur bärisch", both: "alle Richtungen" }[dir];
  return { above: "aufwärts", below: "abwärts", both: "beide" }[dir];
}

export function PriorityBadge({ priority }: { priority: AlertPriority }) {
  return <Badge tone={PRIORITY_TONE[priority] ?? "neutral"}>{PRIORITY_LABEL[priority] ?? priority}</Badge>;
}

export function CategoryBadge({ category }: { category: AlertCategory }) {
  return <Badge tone={CATEGORY_TONE[category] ?? "neutral"}>{CATEGORY_LABEL[category] ?? category}</Badge>;
}

export function DeliveryBadge({ d }: { d: DeliveryView }) {
  return (
    <Badge tone={DELIVERY_TONE[d.status] ?? "neutral"} title={d.last_error ?? undefined}>
      {CHANNEL_LABEL[d.channel] ?? d.channel}: {DELIVERY_LABEL[d.status] ?? d.status}
    </Badge>
  );
}

/** Kompakte Zustellübersicht (interne Zustellung wird nur bei Abweichung gezeigt). */
export function DeliverySummary({ deliveries, className }: { deliveries: DeliveryView[]; className?: string }) {
  const shown = deliveries.filter((d) => d.channel !== "intern" || d.status !== "gesendet");
  if (!shown.length) return null;
  return (
    <span className={cn("inline-flex flex-wrap gap-1", className)}>
      {shown.map((d) => (
        <DeliveryBadge key={d.id} d={d} />
      ))}
    </span>
  );
}

export function useRulesMeta() {
  return useApi<RulesMeta>("/v1/alerts/rules/meta");
}

/** Deutsche Zahleneingabe ("1.234,5" oder "1234.5") → Zahl oder null. */
export function parseNum(s: string | number | null | undefined): number | null {
  if (s === null || s === undefined) return null;
  if (typeof s === "number") return Number.isFinite(s) ? s : null;
  const t = s.trim().replace(/\s/g, "");
  if (!t) return null;
  const norm = t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t;
  const n = Number(norm);
  return Number.isFinite(n) ? n : null;
}

export function numInput(v: number | null | undefined): string {
  return v === null || v === undefined ? "" : String(v).replace(".", ",");
}

/** Lesbare Bedingung einer Regel, z. B. „Kurs steigt auf/über 120,00 EUR (Hysterese 1,20)“. */
export function ruleSummary(r: Pick<RuleView, "kind" | "threshold" | "direction" | "window_minutes" | "hysteresis" | "currency" | "params">): string {
  const thr = r.threshold;
  switch (r.kind) {
    case "price_cross": {
      const base = `Kurs ${directionLabel(r.kind, r.direction)} ${fmtPrice(thr, r.currency ?? undefined)}`;
      return r.hysteresis ? `${base} (Hysterese ${fmtNumber(r.hysteresis)})` : base;
    }
    case "pct_move": {
      const win = r.window_minutes ? `in ${fmtWindow(r.window_minutes)}` : "seit Vortagesschluss";
      const base = `${directionLabel(r.kind, r.direction)} ≥ ${fmtPct(thr, 1, false)} ${win}`;
      return r.hysteresis ? `${base} (Hysterese ${fmtNumber(r.hysteresis, 1)} Pkt.)` : base;
    }
    case "volume_spike":
      return `Volumen ≥ ${fmtNumber(thr, 1)}× Ø 20 Tage`;
    case "news":
      return `Nachricht mit Relevanz ≥ ${fmtNumber(thr, 2)} (nur seriöse Quellen)`;
    case "score_change":
      return `Score ändert sich um ≥ ${fmtNumber(thr, 0)} Punkte (${directionLabel(r.kind, r.direction)})`;
    case "technical_signal": {
      const kinds = Array.isArray(r.params?.kinds) && r.params.kinds.length ? ` (${r.params.kinds.join(", ")})` : "";
      return `Bestätigtes Signal, ${directionLabel(r.kind, r.direction)}${kinds}`;
    }
    case "earnings_reminder":
      return `${fmtNumber(thr, 0)} Tage vor Quartalszahlen`;
    case "data_quality":
      return "Kursdaten veraltet oder fehlerhaft";
    default:
      return r.kind;
  }
}

export function fmtWindow(min: number): string {
  if (min % 1440 === 0) return `${min / 1440} ${min === 1440 ? "Tag" : "Tagen"}`;
  if (min % 60 === 0) return `${min / 60} Std.`;
  return `${min} Min.`;
}

export function fmtCooldown(min: number): string {
  if (!min) return "keine";
  return fmtWindow(min);
}

export function isManaged(r: Pick<RuleView, "managed_by">): boolean {
  return Boolean(r.managed_by);
}

/** Instrumentsuche über /v1/search (Ticker, Name, ISIN). */
export function InstrumentSearch({
  value,
  onChange,
  placeholder = "Ticker, Name oder ISIN",
  autoFocus,
}: {
  value: { id: number; ticker: string; name?: string | null } | null;
  onChange: (v: { id: number; ticker: string; name?: string | null } | null) => void;
  placeholder?: string;
  autoFocus?: boolean;
}) {
  const [q, setQ] = useState("");
  const listId = useId();
  const res = useApi<{ items: SearchItem[] } | SearchItem[]>(q.trim().length >= 1 && !value ? "/v1/search" : null, {
    query: { q: q.trim(), limit: 8 },
  });
  const items = Array.isArray(res.data) ? res.data : (res.data?.items ?? []);
  if (value) {
    return (
      <div className="flex h-9 items-center justify-between gap-2 rounded-md border border-line px-3 text-sm">
        <span className="min-w-0 truncate">
          <span className="font-medium">{value.ticker}</span>
          {value.name ? <span className="ml-2 text-muted">{value.name}</span> : null}
        </span>
        <button type="button" className="rounded-sm text-muted hover:text-fg" onClick={() => onChange(null)} aria-label="Auswahl entfernen">
          <X className="size-4" aria-hidden />
        </button>
      </div>
    );
  }
  return (
    <div className="relative">
      <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
      <Input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder={placeholder}
        className="pl-8"
        autoFocus={autoFocus}
        role="combobox"
        aria-expanded={items.length > 0}
        aria-controls={listId}
        aria-autocomplete="list"
      />
      {q.trim() && (items.length > 0 || res.isFetched) ? (
        <ul id={listId} role="listbox" className="absolute z-20 mt-1 max-h-64 w-full overflow-auto rounded-md border border-line bg-bg py-1 shadow-lg">
          {items.length === 0 ? (
            <li className="px-3 py-2 text-xs text-muted">{res.isError ? "Suche derzeit nicht verfügbar" : "Keine Treffer"}</li>
          ) : (
            items.map((it) => (
              <li key={it.id} role="option" aria-selected={false}>
                <button
                  type="button"
                  className="flex w-full items-baseline gap-2 px-3 py-1.5 text-left text-sm hover:bg-surface-2 focus-visible:bg-surface-2"
                  onClick={() => {
                    onChange({ id: it.id, ticker: it.ticker, name: it.name });
                    setQ("");
                  }}
                >
                  <span className="font-medium">{it.ticker}</span>
                  <span className="truncate text-xs text-muted">{it.name}</span>
                  <span className="ml-auto text-xs text-faint">{it.asset_class}</span>
                </button>
              </li>
            ))
          )}
        </ul>
      ) : null}
    </div>
  );
}

/** Checkbox-Liste der externen Kanäle (intern ist immer aktiv). */
export function ChannelPicker({ value, onChange, disabled }: { value: Channel[]; onChange: (v: Channel[]) => void; disabled?: boolean }) {
  const toggle = (c: Channel) => onChange(value.includes(c) ? value.filter((x) => x !== c) : [...value, c]);
  return (
    <div className="flex flex-wrap gap-4 text-sm">
      <label className="inline-flex items-center gap-2 text-muted">
        <input type="checkbox" checked disabled className="size-4 accent-current" /> Intern (immer)
      </label>
      {(["email", "push"] as Channel[]).map((c) => (
        <label key={c} className="inline-flex items-center gap-2">
          <input type="checkbox" checked={value.includes(c)} onChange={() => toggle(c)} disabled={disabled} className="size-4 accent-current" />
          {CHANNEL_LABEL[c]}
        </label>
      ))}
    </div>
  );
}
