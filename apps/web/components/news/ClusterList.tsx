"use client";
import { ChevronDown, ChevronUp, ShieldCheck } from "lucide-react";
import { useState } from "react";

import { Badge } from "@/components/ui/Badge";
import { InstrumentLink } from "@/components/ui/InstrumentLink";
import { Segmented } from "@/components/ui/Segmented";
import { Empty, ErrorState, Loading } from "@/components/ui/States";
import { fmtDateTime, fmtRelative } from "@/lib/format";
import { useSourcePrefs } from "@/lib/prefs";
import type { NewsCluster } from "@/lib/types/news";

import { useCluster, useClusters } from "./hooks";
import { NewsItemRow } from "./NewsItem";

const FAMILY_LABELS: Record<string, string> = {
  "m&a": "Übernahme/Fusion",
  results: "Zahlen",
  guidance: "Prognose/Ausblick",
  rates: "Zinsen",
  legal: "Recht/Regulierung",
  people: "Personalien",
  capital: "Kapitalmaßnahme",
  labor: "Arbeit/Streik",
  trade: "Handel/Zölle",
  macro: "Konjunktur",
};

function ClusterArticles({ id }: { id: number }) {
  const q = useCluster(id);
  if (q.isLoading) return <Loading rows={3} />;
  if (q.error) return <ErrorState error={q.error} retry={() => q.refetch()} />;
  const d = q.data;
  if (!d) return null;
  return (
    <div className="mt-2 border-l-2 border-line pl-3">
      <p className="text-xs text-muted">Zeitlicher Verlauf ({d.articles.length} Meldungen, älteste zuerst)</p>
      <div className="divide-y divide-line">
        {d.articles.map((n) => (
          <NewsItemRow key={n.id} n={n} dense showInstruments={false} />
        ))}
      </div>
    </div>
  );
}

function ClusterRow({ c }: { c: NewsCluster }) {
  const [open, setOpen] = useState(false);
  const { showSources } = useSourcePrefs();
  return (
    <li className="py-3">
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
        <time dateTime={c.last_seen ?? undefined} title={fmtDateTime(c.last_seen)} className="num">
          {fmtRelative(c.last_seen)}
        </time>
        <Badge>{c.article_count} Meldungen</Badge>
        {c.event_families.map((f) => (
          <Badge key={f} tone="info">
            {FAMILY_LABELS[f] ?? f}
          </Badge>
        ))}
        {c.confirmed_by_reputable ? (
          <span className="inline-flex items-center gap-1 text-up">
            <ShieldCheck className="size-3.5" aria-hidden /> von seriöser Quelle berichtet
          </span>
        ) : (
          <span className="text-faint">keine seriöse Bestätigung</span>
        )}
        {c.max_relevance !== null ? (
          <span>
            Relevanz bis <span className="num text-fg">{Math.round(c.max_relevance * 100)}</span>
          </span>
        ) : null}
      </div>
      <h3 className="mt-1 text-sm font-medium text-fg">{c.lead?.title ?? c.title}</h3>
      {c.summary ? <p className="mt-0.5 line-clamp-2 max-w-3xl text-sm text-muted">{c.summary}</p> : null}
      <div className="mt-1 flex flex-wrap items-center gap-3 text-xs">
        {c.instruments.slice(0, 6).map((i) => (
          <InstrumentLink key={i.id} id={i.id} ticker={i.ticker} name={i.name} />
        ))}
        {showSources && c.sources.length ? <span className="text-muted">Quellen: {c.sources.slice(0, 6).join(", ")}</span> : null}
        <button type="button" className="inline-flex items-center gap-1 text-muted hover:text-fg" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          {open ? <ChevronUp className="size-3.5" aria-hidden /> : <ChevronDown className="size-3.5" aria-hidden />}
          Meldungen
        </button>
      </div>
      {open ? <ClusterArticles id={c.id} /> : null}
    </li>
  );
}

export function ClusterList({ instrumentId }: { instrumentId?: number | null }) {
  const [hours, setHours] = useState<"24" | "72" | "168">("72");
  const [minSize, setMinSize] = useState<"1" | "2" | "3">("2");
  const q = useClusters({ hours: Number(hours), min_size: Number(minSize), instrument_id: instrumentId, limit: 50 });
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3 text-xs text-muted">
        <span>Zeitraum</span>
        <Segmented
          ariaLabel="Zeitraum"
          value={hours}
          onChange={setHours}
          options={[
            { value: "24", label: "24 Std." },
            { value: "72", label: "3 Tage" },
            { value: "168", label: "7 Tage" },
          ]}
        />
        <span>Mindestgröße</span>
        <Segmented
          ariaLabel="Mindestanzahl Meldungen"
          value={minSize}
          onChange={setMinSize}
          options={[
            { value: "1", label: "alle" },
            { value: "2", label: "≥ 2" },
            { value: "3", label: "≥ 3" },
          ]}
        />
      </div>
      <p className="text-xs text-faint">
        Ein Ereigniscluster bündelt Meldungen verschiedener Quellen zum selben Ereignis (ähnliche Überschriften, gleiche
        Unternehmen und Ereignisart innerhalb von 48 Stunden).
      </p>
      {q.isLoading ? (
        <Loading rows={5} />
      ) : q.error ? (
        <ErrorState error={q.error} retry={() => q.refetch()} />
      ) : !q.data?.items.length ? (
        <Empty title="Keine Ereigniscluster" hint="Im gewählten Zeitraum wurden keine Ereignisse mit dieser Mindestgröße erkannt." />
      ) : (
        <ul className="divide-y divide-line">
          {q.data.items.map((c) => (
            <ClusterRow key={c.id} c={c} />
          ))}
        </ul>
      )}
    </div>
  );
}
