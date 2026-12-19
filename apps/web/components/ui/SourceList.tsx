"use client";
import { ChevronDown, ChevronUp, ExternalLink } from "lucide-react";
import { useId, useState } from "react";

import { fmtDateTime } from "@/lib/format";
import { useSourcePrefs } from "@/lib/prefs";

import { Badge, type BadgeTone } from "./Badge";
import { CredibilityBadge, credibilityLabelFor, type CredibilityLabel } from "./CredibilityBadge";

const KIND: Record<string, { label: string; tone: BadgeTone }> = {
  fakt: { label: "Fakt", tone: "neutral" },
  bestaetigt: { label: "bestätigt", tone: "neutral" },
  geruecht: { label: "Gerücht", tone: "warning" },
  meinung: { label: "Meinung", tone: "info" },
  prognose: { label: "Prognose", tone: "info" },
};

const ORDER: CredibilityLabel[] = ["hoch", "mittel", "niedrig", "unbekannt"];

/** Zählt Quellen je Seriositätsstufe (nur Quellen mit Einordnung). */
export function credibilitySummary(sources: Source[]): { label: CredibilityLabel; count: number }[] {
  const counts = new Map<CredibilityLabel, number>();
  for (const s of sources) {
    const hasScore = s.credibility !== null && s.credibility !== undefined;
    if (!s.credibility_label && !hasScore) continue;
    const l =
      s.credibility_label && (ORDER as string[]).includes(s.credibility_label)
        ? (s.credibility_label as CredibilityLabel)
        : credibilityLabelFor(s.credibility ?? null);
    counts.set(l, (counts.get(l) ?? 0) + 1);
  }
  return ORDER.filter((l) => counts.has(l)).map((label) => ({ label, count: counts.get(label) as number }));
}

export type Source = {
  label: string;
  url?: string | null;
  as_of?: string | null;
  kind?: string | null;
  credibility?: number | null;
  credibility_label?: string | null;
};

/**
 * Quellenliste. Quellen werden immer gespeichert, aber nur auf Wunsch angezeigt
 * (Benutzereinstellung sources.show, CONTRACTS §10). Ausgeblendet: Schaltfläche „Quellen (n) anzeigen“,
 * je Instanz aufklappbar. `forceVisible` nur, wo der Nutzer die Quellen ausdrücklich angefordert hat.
 */
export function SourceList({ sources, title = "Quellen", forceVisible = false }: { sources: Source[]; title?: string; forceVisible?: boolean }) {
  const { showSources } = useSourcePrefs();
  const [open, setOpen] = useState(false);
  const listId = useId();
  if (!sources?.length) return <p className="text-xs text-faint">Keine Quellen angegeben.</p>;
  const visible = forceVisible || showSources || open;
  const toggleable = !forceVisible && !showSources;
  const summary = toggleable && !open ? credibilitySummary(sources) : [];
  return (
    <div>
      {toggleable ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          className="inline-flex items-center gap-1 rounded-sm text-xs text-muted hover:text-fg"
          aria-expanded={open}
          aria-controls={listId}
        >
          {open ? <ChevronUp className="size-3.5" aria-hidden /> : <ChevronDown className="size-3.5" aria-hidden />}
          {open ? `${title} ausblenden` : `${title} (${sources.length}) anzeigen`}
        </button>
          {summary.length ? (
            <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1" aria-label="Seriosität der Quellen">
              {summary.map((x) => (
                <span key={x.label} className="inline-flex items-center gap-0.5">
                  <CredibilityBadge score={null} label={x.label} />
                  {x.count > 1 ? <span className="num text-xs text-faint">×{x.count}</span> : null}
                </span>
              ))}
            </span>
          ) : null}
        </div>
      ) : (
        <h3 className="mb-1 text-xs font-medium text-muted">{title}</h3>
      )}
      {visible ? (
        <ul id={listId} className="mt-1 divide-y divide-line text-xs">
          {sources.map((s, i) => (
            <li key={`${s.label}-${i}`} className="flex flex-wrap items-center gap-x-2 gap-y-1 py-1.5">
              {s.url ? (
                <a href={s.url} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-1 text-fg hover:underline">
                  {s.label}
                  <ExternalLink className="size-3 text-muted" aria-hidden />
                  <span className="sr-only">(öffnet in neuem Tab)</span>
                </a>
              ) : (
                <span className="text-fg">{s.label}</span>
              )}
              {s.as_of ? <span className="num text-faint">{fmtDateTime(s.as_of)}</span> : null}
              {s.kind && KIND[s.kind] ? <Badge tone={KIND[s.kind].tone}>{KIND[s.kind].label}</Badge> : null}
              {s.credibility_label || (s.credibility !== null && s.credibility !== undefined) ? (
                <CredibilityBadge score={s.credibility ?? null} label={s.credibility_label} />
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
