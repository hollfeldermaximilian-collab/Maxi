"use client";
import { useState } from "react";

import { BarChart } from "@/components/charts/BarChart";
import { LineChart } from "@/components/charts/LineChart";
import { InstrumentLink } from "@/components/ui/InstrumentLink";
import { Panel } from "@/components/ui/Panel";
import { Segmented } from "@/components/ui/Segmented";
import { Stat } from "@/components/ui/Stat";
import { Empty, ErrorState, Loading } from "@/components/ui/States";
import { fmtNumber } from "@/lib/format";

import { useSentiment } from "./hooks";
import { sentimentText } from "./NewsItem";

export function SentimentView() {
  const [days, setDays] = useState<"7" | "14" | "30">("14");
  const q = useSentiment({ days: Number(days) });
  const d = q.data;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3 text-xs text-muted">
        Zeitraum
        <Segmented
          ariaLabel="Zeitraum"
          value={days}
          onChange={setDays}
          options={[
            { value: "7", label: "7 Tage" },
            { value: "14", label: "14 Tage" },
            { value: "30", label: "30 Tage" },
          ]}
        />
      </div>
      {q.isLoading ? (
        <Loading rows={6} />
      ) : q.error ? (
        <ErrorState error={q.error} retry={() => q.refetch()} />
      ) : !d || d.articles === 0 ? (
        <Empty
          title="Keine auswertbaren Meldungen"
          hint="Die Stimmung wird nur aus signalfähigen Meldungen (ausreichende Seriosität) berechnet. Ohne solche Meldungen wird keine Stimmung angezeigt."
        />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <Stat label="Gesamtstimmung" value={<span className={sentimentText(d.overall).cls}>{d.overall !== null ? fmtNumber(d.overall, 2) : "–"}</span>} />
            <Stat label="Einordnung" value={d.label ?? "–"} />
            <Stat label="Ereignisse ausgewertet" value={<span className="num">{d.articles}</span>} />
            <Stat label="Ausgeschlossen (geringe Seriosität)" value={<span className="num">{d.excluded_low_credibility}</span>} />
          </div>
          <Panel title="Verlauf (−1 sehr negativ … +1 sehr positiv)">
            <LineChart
              height={200}
              ariaLabel="Nachrichtenstimmung pro Tag"
              baseline={0}
              series={[{ label: "Stimmung", data: d.series.map((p) => ({ x: p.date, y: p.sentiment })) }]}
              yFormat={(v) => fmtNumber(v, 2)}
            />
          </Panel>
          <div className="grid gap-6 lg:grid-cols-2">
            <Panel title="Branchen">
              <BarChart
                horizontal
                diverging
                ariaLabel="Stimmung nach Branche"
                valueFormat={(v) => fmtNumber(v, 2)}
                data={(d.sectors ?? []).slice(0, 12).map((s) => ({ label: `${s.sector} (${s.count})`, value: s.sentiment }))}
              />
            </Panel>
            <Panel title="Unternehmen">
              <div className="grid gap-4 sm:grid-cols-2">
                {[
                  { title: "Positivste", rows: d.most_positive ?? [] },
                  { title: "Negativste", rows: d.most_negative ?? [] },
                ].map((col) => (
                  <div key={col.title}>
                    <h3 className="mb-1 text-xs font-medium text-muted">{col.title}</h3>
                    {col.rows.length ? (
                      <ul className="space-y-1 text-sm">
                        {col.rows.map((r) => (
                          <li key={r.instrument_id} className="flex items-center justify-between gap-2">
                            {r.ticker ? <InstrumentLink id={r.instrument_id} ticker={r.ticker} name={null} /> : <span>#{r.instrument_id}</span>}
                            <span className={`num text-xs ${sentimentText(r.sentiment).cls}`}>
                              {fmtNumber(r.sentiment, 2)} · {r.count}
                            </span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-xs text-faint">keine</p>
                    )}
                  </div>
                ))}
              </div>
            </Panel>
          </div>
          <p className="text-xs text-faint">{d.method}</p>
        </>
      )}
    </div>
  );
}
