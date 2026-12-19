"use client";
/** Slot für die Instrumentseite (Vertrag §6): Nachrichten, Ereignisse und Nachrichtenstimmung eines Instruments. */
import Link from "next/link";
import { useState } from "react";

import { Segmented } from "@/components/ui/Segmented";
import { Empty, ErrorState, Loading } from "@/components/ui/States";
import { fmtNumber } from "@/lib/format";
import { useSourcePrefs } from "@/lib/prefs";

import { useNews, useSentiment } from "./hooks";
import { NewsItemRow, sentimentText } from "./NewsItem";

export function InstrumentNews({ instrumentId }: { instrumentId: number }) {
  const { minCredibility } = useSourcePrefs();
  const [mode, setMode] = useState<"events" | "all">("events");
  const news = useNews({ instrument_id: instrumentId, collapse: mode === "events", min_credibility: minCredibility || null, limit: 15 });
  const sent = useSentiment({ instrument_id: instrumentId, days: 14 });
  const fs = sent.data?.factor_scores;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-muted">
        <div className="flex flex-wrap items-center gap-4">
          <span>
            Nachrichtenstimmung (14 T.):{" "}
            {sent.data && sent.data.overall !== null ? (
              <span className={sentimentText(sent.data.overall).cls}>
                {sent.data.label} <span className="num">{fmtNumber(sent.data.overall, 2)}</span>
              </span>
            ) : (
              <span className="text-faint">zu wenig seriöse Meldungen</span>
            )}
          </span>
          {fs?.sentiment ? (
            <span title={fs.sentiment.reason}>
              Faktor Stimmung <span className="num text-fg">{Math.round(fs.sentiment.score)}</span>
            </span>
          ) : null}
          {fs?.news ? (
            <span title={fs.news.reason}>
              Faktor Nachrichten <span className="num text-fg">{Math.round(fs.news.score)}</span>
            </span>
          ) : null}
        </div>
        <Segmented
          ariaLabel="Darstellung"
          value={mode}
          onChange={setMode}
          options={[
            { value: "events", label: "je Ereignis" },
            { value: "all", label: "alle Meldungen" },
          ]}
        />
      </div>
      {news.isLoading ? (
        <Loading rows={4} />
      ) : news.error ? (
        <ErrorState error={news.error} retry={() => news.refetch()} />
      ) : !news.data?.items.length ? (
        <Empty title="Keine Nachrichten" hint="Zu diesem Instrument liegen derzeit keine Meldungen vor." />
      ) : (
        <div className="divide-y divide-line">
          {news.data.items.map((n) => (
            <NewsItemRow key={n.id} n={n} showInstruments={false} />
          ))}
        </div>
      )}
      <div className="flex justify-end gap-4 text-xs">
        <Link href={`/nachrichten?tab=graph`} className="text-accent hover:underline">
          Unternehmensgraph →
        </Link>
        <Link href="/nachrichten" className="text-accent hover:underline">
          Alle Nachrichten →
        </Link>
      </div>
    </div>
  );
}
