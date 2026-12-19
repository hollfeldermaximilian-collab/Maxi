"use client";
/** Slot /admin: Qualität der KI – Kosten, Latenz, Sperrquote, Fallbacks, Prompt-Versionen. */
import Link from "next/link";
import { useState } from "react";

import { Badge } from "@/components/ui/Badge";
import { KeyValue } from "@/components/ui/KeyValue";
import { Segmented } from "@/components/ui/Segmented";
import { Empty, ErrorState, Loading } from "@/components/ui/States";
import { useApi } from "@/lib/api";
import { fmtDateTime, fmtNumber, fmtPct } from "@/lib/format";
import type { AiQuality } from "@/lib/types/ai";

function Counts({ data }: { data: Record<string, number> }) {
  const entries = Object.entries(data).sort((a, b) => b[1] - a[1]);
  if (!entries.length) return <span className="text-faint">–</span>;
  return (
    <span className="flex flex-wrap gap-1.5">
      {entries.map(([k, v]) => (
        <Badge key={k} tone="neutral">
          {k}: <span className="num ml-1">{v}</span>
        </Badge>
      ))}
    </span>
  );
}

function ms(v: number | null) {
  return v === null ? "–" : `${fmtNumber(v / 1000, 1)} s`;
}

export function AdminAiQuality() {
  const [days, setDays] = useState("30");
  const q = useApi<AiQuality>("/v1/analyses/quality", { query: { days } });
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-medium text-fg">KI-Qualität</h3>
        <Segmented
          ariaLabel="Zeitraum"
          size="sm"
          value={days}
          onChange={setDays}
          options={[
            { value: "1", label: "24 h" },
            { value: "7", label: "7 T." },
            { value: "30", label: "30 T." },
          ]}
        />
      </div>
      {q.isLoading ? (
        <Loading rows={5} />
      ) : q.error ? (
        <ErrorState error={q.error} retry={() => q.refetch()} />
      ) : !q.data ? null : (
        <>
          <KeyValue
            columns={3}
            items={[
              { label: "KI verfügbar", value: q.data.status.available ? "ja" : (q.data.status.reason_text ?? q.data.status.reason ?? "nein") },
              { label: "Modell", value: q.data.status.model ?? "–", hint: "Serverseitige Fallbacks aktiv" },
              { label: "Heute ausgegeben", value: `${fmtNumber(q.data.status.spent_today_usd ?? 0, 4)} $ von ${fmtNumber(q.data.status.daily_budget_usd ?? 0, 2)} $` },
              { label: "Aufrufe", value: fmtNumber(q.data.calls.total, 0) },
              { label: "Kosten (Zeitraum)", value: `${fmtNumber(q.data.calls.cost_usd, 4)} $` },
              { label: "Latenz p50 / p95", value: `${ms(q.data.calls.latency_p50_ms)} / ${ms(q.data.calls.latency_p95_ms)}` },
              { label: "Fallback genutzt", value: fmtNumber(q.data.calls.fallback_used, 0) },
              { label: "Ablehnungen", value: fmtNumber(q.data.calls.refusals, 0) },
              {
                label: "Sperrquote",
                value: q.data.analyses.block_rate === null ? "–" : fmtPct(q.data.analyses.block_rate * 100, 1, false),
                hint: `${q.data.analyses.blocked} von ${q.data.analyses.total} Analysen gesperrt`,
              },
            ]}
          />
          <KeyValue
            columns={1}
            items={[
              { label: "Aufrufstatus", value: <Counts data={q.data.calls.by_status} /> },
              { label: "Analysen nach Art", value: <Counts data={q.data.analyses.by_mode} /> },
              { label: "Prompt-Versionen (Aufrufe)", value: <Counts data={q.data.calls.prompt_versions} /> },
              { label: "Gesperrt wegen", value: <Counts data={q.data.analyses.block_reasons} /> },
              { label: "Bediente Modelle", value: <Counts data={q.data.calls.models} /> },
            ]}
          />
          {q.data.calls.by_task.length ? (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-muted">
                  <tr>
                    <th className="py-1 pr-3 font-normal">Aufgabe</th>
                    <th className="py-1 pr-3 text-right font-normal">Aufrufe</th>
                    <th className="py-1 pr-3 text-right font-normal">Fehler</th>
                    <th className="py-1 pr-3 text-right font-normal">Kosten</th>
                    <th className="py-1 text-right font-normal">p95</th>
                  </tr>
                </thead>
                <tbody className="num divide-y divide-line">
                  {q.data.calls.by_task.map((t) => (
                    <tr key={t.task}>
                      <td className="py-1 pr-3 font-sans">{t.task}</td>
                      <td className="py-1 pr-3 text-right">{t.calls}</td>
                      <td className="py-1 pr-3 text-right">{t.errors}</td>
                      <td className="py-1 pr-3 text-right">{fmtNumber(t.cost_usd, 4)} $</td>
                      <td className="py-1 text-right">{ms(t.latency_p95_ms)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty title="Keine KI-Aufrufe im Zeitraum" />
          )}
          {q.data.recent_blocked.length ? (
            <div>
              <h4 className="mb-1 text-xs font-medium text-muted">Zuletzt gesperrt</h4>
              <ul className="divide-y divide-line text-sm">
                {q.data.recent_blocked.map((a) => (
                  <li key={a.id} className="flex flex-wrap items-baseline justify-between gap-2 py-1.5">
                    <Link href={`/ki-analysen?id=${a.id}`} className="text-fg hover:underline">
                      {a.component_label} {a.instrument?.ticker ?? (a.scope === "market" ? "Markt" : "")}
                    </Link>
                    <span className="text-xs text-muted">{a.blocked_reason}</span>
                    <span className="num text-xs text-faint">{fmtDateTime(a.as_of)}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
