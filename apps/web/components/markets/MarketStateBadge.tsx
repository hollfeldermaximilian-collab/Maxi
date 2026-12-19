import { Badge } from "@/components/ui/Badge";
import { fmtDateTime } from "@/lib/format";
import type { MarketState } from "@/lib/types/markets";

const LABEL: Record<string, string> = {
  open: "Geöffnet",
  always: "24/7",
  closed: "Geschlossen",
  break: "Mittagspause",
  holiday: "Feiertag",
  weekend: "Wochenende",
  unknown: "Unbekannt",
};

/** Marktstatus als Text (keine Statusfarbe – Grün ist Kursanstiegen/Live-Daten vorbehalten). */
export function MarketStateBadge({ market }: { market: MarketState | null | undefined }) {
  if (!market) return <span className="text-faint">–</span>;
  const title = [
    market.next_close_utc && market.is_open ? `Schließt: ${fmtDateTime(market.next_close_utc)}` : null,
    market.next_open_utc && !market.is_open ? `Öffnet: ${fmtDateTime(market.next_open_utc)}` : null,
    market.timezone ? `Zeitzone: ${market.timezone}` : null,
  ]
    .filter(Boolean)
    .join("\n");
  return (
    <Badge tone={market.is_open ? "info" : "neutral"} title={title || undefined}>
      {LABEL[market.state] ?? market.state}
    </Badge>
  );
}
