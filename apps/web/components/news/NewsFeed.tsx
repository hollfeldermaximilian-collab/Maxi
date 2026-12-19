"use client";
import { RotateCw } from "lucide-react";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { Empty, ErrorState, Loading } from "@/components/ui/States";
import { Toggle } from "@/components/ui/Toggle";
import { useSourcePrefs } from "@/lib/prefs";
import { MEDIA_TYPE_OPTIONS } from "@/lib/types/news";

import { useNewsInfinite, type NewsFilters } from "./hooks";
import { NewsItemRow } from "./NewsItem";

const INFO_OPTIONS = [
  { value: "", label: "Alle Arten" },
  { value: "bestaetigt", label: "Meldungen" },
  { value: "geruecht", label: "Gerüchte" },
  { value: "meinung", label: "Meinungen" },
  { value: "prognose", label: "Prognosen" },
];

const CRED_OPTIONS = [
  { value: "0", label: "Jede Seriosität" },
  { value: "40", label: "ab mittel (≥ 40)" },
  { value: "70", label: "nur hoch (≥ 70)" },
];

const REL_OPTIONS = [
  { value: "", label: "Jede Relevanz" },
  { value: "0.4", label: "Relevanz ≥ 40" },
  { value: "0.6", label: "Relevanz ≥ 60" },
  { value: "0.75", label: "Relevanz ≥ 75" },
];

const HOURS_OPTIONS = [
  { value: "", label: "Gesamter Zeitraum" },
  { value: "24", label: "24 Stunden" },
  { value: "72", label: "3 Tage" },
  { value: "168", label: "7 Tage" },
  { value: "720", label: "30 Tage" },
];

function useDebounced<T>(value: T, ms = 350): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export function NewsFeed({ initial }: { initial?: Partial<NewsFilters> }) {
  const { minCredibility } = useSourcePrefs();
  const [q, setQ] = useState(initial?.q ?? "");
  const [infoType, setInfoType] = useState(initial?.info_type ?? "");
  const [mediaType, setMediaType] = useState(initial?.media_type ?? "");
  const [minCred, setMinCred] = useState<string | null>(null);
  const [minRel, setMinRel] = useState("");
  const [hours, setHours] = useState("168");
  const [collapse, setCollapse] = useState(true);
  const [topic, setTopic] = useState(initial?.topic ?? "");
  const dq = useDebounced(q);
  const effectiveCred = minCred ?? String(minCredibility || 0);

  const query = useNewsInfinite({
    ...initial,
    q: dq.trim() || null,
    info_type: infoType || null,
    media_type: mediaType || null,
    min_credibility: Number(effectiveCred) || null,
    min_relevance: minRel ? Number(minRel) : null,
    hours: hours ? Number(hours) : null,
    topic: topic || null,
    collapse,
  });
  const items = query.data?.pages.flatMap((p) => p.items) ?? [];
  const total = query.data?.pages[0]?.total ?? null;

  return (
    <div className="flex flex-col gap-3">
      <form
        role="search"
        aria-label="Nachrichten filtern"
        className="grid gap-2 sm:grid-cols-2 lg:grid-cols-6"
        onSubmit={(e) => e.preventDefault()}
      >
        <label className="lg:col-span-2">
          <span className="sr-only">Suche</span>
          <Input type="search" placeholder="Suchen (Titel, Text) …" value={q} onChange={(e) => setQ(e.target.value)} maxLength={200} />
        </label>
        <label>
          <span className="sr-only">Informationsart</span>
          <Select options={INFO_OPTIONS} value={infoType} onChange={(e) => setInfoType(e.target.value)} />
        </label>
        <label>
          <span className="sr-only">Medientyp</span>
          <Select
            options={[{ value: "", label: "Alle Medien" }, ...MEDIA_TYPE_OPTIONS]}
            value={mediaType}
            onChange={(e) => setMediaType(e.target.value)}
          />
        </label>
        <label>
          <span className="sr-only">Mindestseriosität</span>
          <Select options={CRED_OPTIONS} value={effectiveCred} onChange={(e) => setMinCred(e.target.value)} />
        </label>
        <label>
          <span className="sr-only">Mindestrelevanz</span>
          <Select options={REL_OPTIONS} value={minRel} onChange={(e) => setMinRel(e.target.value)} />
        </label>
        <label>
          <span className="sr-only">Zeitraum</span>
          <Select options={HOURS_OPTIONS} value={hours} onChange={(e) => setHours(e.target.value)} />
        </label>
        {topic ? (
          <div className="flex items-center gap-2 text-xs text-muted lg:col-span-2">
            Thema <span className="text-fg">#{topic}</span>
            <button type="button" className="text-accent hover:underline" onClick={() => setTopic("")}>
              entfernen
            </button>
          </div>
        ) : null}
        <Toggle
          className="lg:col-span-3"
          checked={collapse}
          onChange={setCollapse}
          label="Je Ereignis nur die relevanteste Meldung"
          description="Mehrere Meldungen zum selben Ereignis werden zusammengefasst."
        />
      </form>

      <div className="flex items-center justify-between text-xs text-muted">
        <span aria-live="polite">{total !== null ? `${total} Meldungen` : ""}</span>
        <Button size="sm" variant="ghost" onClick={() => query.refetch()} loading={query.isFetching && !query.isFetchingNextPage}>
          <RotateCw aria-hidden /> Aktualisieren
        </Button>
      </div>

      {query.isLoading ? (
        <Loading rows={6} />
      ) : query.error ? (
        <ErrorState error={query.error} retry={() => query.refetch()} />
      ) : items.length === 0 ? (
        <Empty
          title="Keine Nachrichten"
          hint="Für diese Filter liegen keine Meldungen vor. Nachrichtenquellen werden unter „Quellen“ verwaltet; ohne konfigurierte Quellen bleibt der Feed leer."
        />
      ) : (
        <div className="divide-y divide-line">
          {items.map((n) => (
            <NewsItemRow key={n.id} n={n} />
          ))}
        </div>
      )}
      {query.hasNextPage ? (
        <div>
          <Button size="sm" onClick={() => query.fetchNextPage()} loading={query.isFetchingNextPage}>
            Mehr laden
          </Button>
        </div>
      ) : null}
    </div>
  );
}
