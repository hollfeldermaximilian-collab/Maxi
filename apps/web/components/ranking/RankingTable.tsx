"use client";
import Link from "next/link";

import { Badge } from "@/components/ui/Badge";
import { Change } from "@/components/ui/Change";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { FreshnessBadge } from "@/components/ui/FreshnessBadge";
import { InstrumentLink } from "@/components/ui/InstrumentLink";
import { ScoreBadge } from "@/components/ui/ScoreBadge";
import { Tooltip } from "@/components/ui/Tooltip";
import { fmtDateTime, fmtPrice } from "@/lib/format";
import type { RankingEntry, RankingView } from "@/lib/types/ranking";

import { LockedNotice, num, pct01, RankChange, RiskBadge } from "./shared";

function Reasons({ reasons }: { reasons: string[] }) {
  const main = reasons.filter((r) => !r.startsWith("Rangänderung"));
  if (!main.length) return null;
  return (
    <Tooltip
      content={
        <ul className="max-w-xs space-y-1 text-left">
          {main.map((r, i) => (
            <li key={i}>{r}</li>
          ))}
        </ul>
      }
    >
      <span className="line-clamp-1 cursor-help text-xs text-muted">{main[0]}</span>
    </Tooltip>
  );
}

/** Rangliste als Tabelle; zeigt Sperre, Marktumfeld und dokumentierte Regel. */
export function RankingTable({ ranking, compact = false }: { ranking: RankingView; compact?: boolean }) {
  const ctx = ranking.market_context ?? {};
  const columns: Column<RankingEntry>[] = [
    { key: "rank", header: "#", cell: (e) => <span className="num font-medium">{e.rank}</span>, sortValue: (e) => e.rank, width: 36 },
    { key: "chg", header: "±", srHeader: "Rangänderung", cell: (e) => <RankChange rank={e.rank} prev={e.prev_rank} />, width: 44 },
    {
      key: "name",
      header: "Wert",
      cell: (e) => (
        <div className="min-w-0">
          <InstrumentLink id={e.instrument_id} ticker={e.ticker ?? String(e.instrument_id)} name={e.name} />
          {!compact ? <Reasons reasons={e.reasons} /> : null}
        </div>
      ),
      sortValue: (e) => e.ticker ?? "",
    },
    {
      key: "score",
      header: "Score",
      cell: (e) => <ScoreBadge score={e.score?.total ?? null} rating={e.score?.rating} />,
      sortValue: (e) => e.score?.total ?? null,
      align: "right",
    },
    {
      key: "rank_score",
      header: "Rangwert",
      cell: (e) => <span className="num">{num(e.rank_score, 1)}</span>,
      sortValue: (e) => e.rank_score,
      align: "right",
      hideBelow: "md",
    },
    {
      key: "price",
      header: "Kurs",
      cell: (e) =>
        e.quote ? (
          <div className="flex flex-col items-end">
            <span className="num">{fmtPrice(e.quote.price, e.quote.currency)}</span>
            <span className="flex items-center gap-1">
              <Change value={e.quote.change_pct} />
              <FreshnessBadge freshness={e.quote.freshness} compact />
            </span>
          </div>
        ) : (
          <span className="text-faint">–</span>
        ),
      sortValue: (e) => e.quote?.change_pct ?? null,
      align: "right",
      hideBelow: compact ? "lg" : "sm",
    },
    {
      key: "risk",
      header: "Risiko",
      cell: (e) => <RiskBadge risk={e.score?.risk} />,
      sortValue: (e) => e.score?.risk ?? null,
      hideBelow: "lg",
    },
    {
      key: "cov",
      header: "Abdeckung",
      cell: (e) => <span className="num text-muted">{pct01(e.score?.coverage)}</span>,
      sortValue: (e) => e.score?.coverage ?? null,
      align: "right",
      hideBelow: "lg",
    },
  ];
  if (!compact) {
    columns.push({
      key: "idea",
      header: "Idee",
      cell: (e) =>
        e.idea_id ? (
          <Link href={`/ideen?idee=${e.idea_id}`} className="text-xs text-accent hover:underline">
            ansehen
          </Link>
        ) : (
          <span className="text-xs text-faint">–</span>
        ),
      align: "right",
      hideBelow: "md",
    });
  }

  return (
    <div className="space-y-3">
      {ranking.locked ? <LockedNotice reason={ranking.lock_reason} lastValid={ranking.last_valid} /> : null}
      {!compact ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
          {ranking.description ? <span>{ranking.description}</span> : null}
          {ranking.as_of ? <span>Stand {fmtDateTime(ranking.as_of)}</span> : null}
          {ranking.model_version ? <Badge tone="neutral">Modell {ranking.model_version}</Badge> : null}
          {ctx.weak_market ? (
            <Badge tone="warning" title={(ctx.weak_reasons ?? []).join("; ")}>
              Schwaches Marktumfeld
            </Badge>
          ) : null}
        </div>
      ) : null}
      <DataTable
        caption={`Rangliste ${ranking.label}`}
        columns={columns}
        rows={ranking.entries}
        rowKey={(e) => e.instrument_id}
        dense={compact}
        empty={
          <span className="text-sm text-muted">
            {ranking.locked
              ? "Gesperrt – keine Einträge."
              : ranking.note ?? "Kein Wert erfüllt derzeit die Kriterien. Es werden keine Einträge erzwungen."}
          </span>
        }
      />
      {!compact && (ctx.notes?.length || ctx.excluded) ? (
        <details className="text-xs text-muted">
          <summary className="cursor-pointer select-none">Regel, Hinweise und Ausschlüsse</summary>
          <div className="mt-2 space-y-1">
            {ctx.rule ? <p>Regel: {ctx.rule}</p> : null}
            {ctx.threshold !== undefined && ctx.threshold !== null && Number.isFinite(ctx.threshold) ? (
              <p>Mindestwert: {num(ctx.threshold, 0)}</p>
            ) : null}
            {(ctx.notes ?? []).map((n, i) => (
              <p key={i}>{n}</p>
            ))}
            {ctx.excluded && Object.keys(ctx.excluded).length ? (
              <p>
                Ausgeschlossen:{" "}
                {Object.entries(ctx.excluded)
                  .map(([k, v]) => `${k} (${v})`)
                  .join(", ")}
              </p>
            ) : null}
            {ctx.candidates !== undefined ? (
              <p>
                Kandidaten {ctx.candidates}, ranglistenfähig {ctx.eligible ?? "–"}, Anteil veraltet {pct01(ctx.stale_share)}
              </p>
            ) : null}
          </div>
        </details>
      ) : null}
    </div>
  );
}
