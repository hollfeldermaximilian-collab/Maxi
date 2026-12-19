"use client";
/** Darstellung eines gespeicherten Berichts: deterministische Abschnitte, optionale KI-Zusammenfassung, Quellen auf Wunsch. */
import { useMemo } from "react";

import { DataTable, type Column } from "@/components/ui/DataTable";
import { Badge } from "@/components/ui/Badge";
import { Disclaimer } from "@/components/ui/Disclaimer";
import { KeyValue } from "@/components/ui/KeyValue";
import { SourceList } from "@/components/ui/SourceList";
import { fmtDate, fmtDateTime } from "@/lib/format";
import type { Report, ReportSection } from "@/lib/types/macro";

import { fmtCell, StatusBadge, toSources } from "./shared";

function factValue(v: unknown, unit: string | null): string {
  if (v === null || v === undefined) return "–";
  if (typeof v === "number" && unit === "anteil") return `${(v * 100).toLocaleString("de-DE", { maximumFractionDigits: 1 })} %`;
  if (typeof v === "number") return `${v.toLocaleString("de-DE", { maximumFractionDigits: 2 })}${unit ? ` ${unit}` : ""}`;
  return `${String(v)}${unit && unit !== "anteil" ? ` ${unit}` : ""}`;
}

function Section({ s, sources }: { s: ReportSection; sources: Report["sources"] }) {
  const cols = useMemo<Column<Record<string, unknown>>[]>(
    () =>
      s.columns.map((c) => ({
        key: c.key,
        header: c.label,
        cell: (r) => fmtCell(r[c.key], c.format),
        sortValue: (r) => {
          const v = r[c.key];
          return typeof v === "number" || typeof v === "string" ? v : null;
        },
        align: c.format === "number" || c.format === "pct" ? "right" : "left",
      })),
    [s.columns],
  );
  const rows = useMemo<Record<string, unknown>[]>(() => s.rows.map((r, i) => ({ ...r, __k: `${s.key}-${i}` })), [s.rows, s.key]);
  const own = useMemo(() => {
    const ids = new Set(s.source_ids);
    return sources.filter((x) => ids.has(x.id));
  }, [s.source_ids, sources]);
  return (
    <section aria-labelledby={`abschnitt-${s.key}`} className="space-y-3 border-t border-line pt-4 first:border-t-0 first:pt-0">
      <div className="flex flex-wrap items-center gap-2">
        <h3 id={`abschnitt-${s.key}`} className="text-sm font-semibold text-fg">
          {s.title}
        </h3>
        {s.status !== "ok" ? <StatusBadge status={s.status} /> : null}
      </div>
      {s.text ? <p className="text-sm text-fg">{s.text}</p> : null}
      {s.facts.length ? (
        <KeyValue columns={3} items={s.facts.map((f) => ({ label: f.label, value: factValue(f.value, f.unit), hint: f.hint ?? undefined }))} />
      ) : null}
      {s.rows.length && s.columns.length ? (
        <DataTable<Record<string, unknown>> dense caption={s.title} columns={cols} rows={rows} rowKey={(r) => String(r.__k)} />
      ) : null}
      {s.note ? <p className="text-xs text-faint">{s.note}</p> : null}
      {own.length ? <SourceList sources={toSources(own)} title={`Quellen zu „${s.title}“`} /> : null}
    </section>
  );
}

export function ReportView({ report }: { report: Report }) {
  return (
    <article className="space-y-5" aria-label={report.title}>
      <header className="space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="info">{report.kind_label}</Badge>
          <span className="text-xs text-muted">
            Zeitraum {fmtDate(report.period_start)}
            {report.period_end !== report.period_start ? ` – ${fmtDate(report.period_end)}` : ""} · erstellt {fmtDateTime(report.created_at)} ·
            unveränderlich gespeichert
          </span>
        </div>
        {report.summary ? <p className="text-sm text-fg">{report.summary}</p> : null}
      </header>
      {report.narrative ? (
        <div className="rounded-md border border-line bg-surface-2 p-3">
          <p className="mb-1 text-xs font-medium text-muted">{report.narrative_meta?.label ?? "KI-Zusammenfassung – kann irren"}</p>
          <p className="whitespace-pre-line text-sm text-fg">{report.narrative}</p>
        </div>
      ) : report.narrative_meta?.status && report.narrative_meta.status !== "deaktiviert" ? (
        <p className="text-xs text-faint">
          Keine KI-Zusammenfassung ({report.narrative_meta.status === "verworfen" ? "verworfen: Zahlen nicht belegt" : report.narrative_meta.reason ?? report.narrative_meta.status}).
        </p>
      ) : null}
      {report.sections.map((s) => (
        <Section key={s.key} s={s} sources={report.sources} />
      ))}
      <SourceList sources={toSources(report.sources)} title="Alle Quellen des Berichts" />
      <Disclaimer kind="analyse" />
    </article>
  );
}
