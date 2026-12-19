"use client";
/** Slot Detailseite: Gesamtscore mit Faktorzerlegung, Abdeckung, Klasse; Risiko und Konfidenz getrennt (Kap. 09). */
import { LineChart } from "@/components/charts/LineChart";
import { Badge } from "@/components/ui/Badge";
import { Panel } from "@/components/ui/Panel";
import { ScoreBadge } from "@/components/ui/ScoreBadge";
import { Stat } from "@/components/ui/Stat";
import { Empty, ErrorState, Loading } from "@/components/ui/States";
import { Tooltip } from "@/components/ui/Tooltip";
import { useApi } from "@/lib/api";
import { fmtDateTime, fmtNumber } from "@/lib/format";
import type { FactorComponent, ScoreResponse } from "@/lib/types/ranking";

import { num, pct01, RiskBadge } from "./shared";

function FactorRow({ k, c }: { k: string; c: FactorComponent }) {
  const v = c.score;
  return (
    <li className="grid grid-cols-[7.5rem_1fr_3rem] items-center gap-2 py-1.5 sm:grid-cols-[9rem_1fr_3rem_4.5rem]">
      <Tooltip content={<span className="block max-w-xs text-left">{c.reason || "–"}</span>}>
        <span className="cursor-help truncate text-sm">{c.label}</span>
      </Tooltip>
      <div className="h-2 overflow-hidden rounded-full bg-surface-2" role="img" aria-label={`${c.label}: ${v === null ? "nicht verfügbar" : fmtNumber(v, 0)}`}>
        {v !== null ? (
          <div className={`h-full rounded-full ${v >= 70 ? "bg-up" : v >= 50 ? "bg-accent" : v >= 30 ? "bg-warn" : "bg-down"}`} style={{ width: `${Math.max(2, v)}%` }} />
        ) : (
          <div className="h-full w-full bg-[repeating-linear-gradient(45deg,transparent,transparent_4px,var(--color-line)_4px,var(--color-line)_6px)]" />
        )}
      </div>
      <span className="num text-right text-sm">{v === null ? <span className="text-faint">–</span> : fmtNumber(v, 0)}</span>
      <span className="num hidden text-right text-xs text-faint sm:inline" title="Gewicht / Beitrag zum Score">
        {fmtNumber(c.weight, 0)} · {c.contribution === null ? "–" : fmtNumber(c.contribution, 1)}
      </span>
      {!c.available ? <span className="col-span-full -mt-1 text-xs text-faint">{k}: {c.reason}</span> : null}
    </li>
  );
}

export function InstrumentScore({ instrumentId }: { instrumentId: number }) {
  const q = useApi<ScoreResponse>(`/v1/scores/${instrumentId}`, { refetchInterval: 600_000 });
  if (q.isLoading) return <Panel title="Gesamtscore"><Loading rows={5} /></Panel>;
  if (q.isError) return <Panel title="Gesamtscore"><ErrorState error={q.error} retry={() => q.refetch()} /></Panel>;
  const d = q.data;
  if (!d) return null;
  const s = d.score;
  if (!s) {
    return (
      <Panel title="Gesamtscore">
        <Empty title="Kein Score" hint={d.note ?? undefined} />
      </Panel>
    );
  }
  const order = Object.entries(s.components).sort((a, b) => (b[1].weight ?? 0) - (a[1].weight ?? 0));
  const hist = d.history.filter((h) => h.total !== null).map((h) => ({ x: h.as_of, y: h.total }));
  return (
    <Panel
      title="Gesamtscore"
      actions={<span className="text-xs text-muted">Stand {fmtDateTime(s.as_of)} · Modell {s.score_version}</span>}
      footer={<p className="text-xs text-faint">{s.disclaimer}</p>}
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label="Score" value={<ScoreBadge score={s.total} rating={s.rating} />} hint={s.rating_label ?? undefined} />
          <Stat label="Abdeckung" value={<span className="num">{pct01(s.coverage)}</span>} hint={s.eligible ? "ranglistenfähig" : "nicht ranglistenfähig"} />
          <Stat label="Konfidenz" value={<span className="num">{pct01(s.confidence)}</span>} hint="getrennt vom Score" />
          <Stat label="Datenqualität" value={<span className="num">{pct01(s.data_quality)}</span>} />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <RiskBadge risk={s.risk} />
          <span className="text-xs text-faint">Risikobasis: {s.risk_basis === "risikoqualitaet" ? "Risikoqualität" : s.risk_basis === "volatilitaet_60t" ? "Volatilität 60 Tage" : "nicht verfügbar"}</span>
          {!s.eligible
            ? s.ineligible_reasons.map((r, i) => (
                <Badge key={i} tone="warning">
                  {r}
                </Badge>
              ))
            : null}
        </div>
        <div>
          <div className="mb-1 hidden grid-cols-[9rem_1fr_3rem_4.5rem] gap-2 text-xs text-faint sm:grid">
            <span>Faktor</span>
            <span />
            <span className="text-right">Wert</span>
            <span className="text-right">Gew. · Beitrag</span>
          </div>
          <ul className="divide-y divide-line">
            {order.map(([k, c]) => (
              <FactorRow key={k} k={k} c={c} />
            ))}
          </ul>
          <p className="mt-1 text-xs text-faint">
            Fehlende Faktoren werden nicht neutral ersetzt: Score = Σ(Gewicht × Wert) ÷ Σ Gewichte der verfügbaren Faktoren.
          </p>
        </div>
        {s.data_quality_notes.length ? <p className="text-xs text-muted">Datenqualität: {s.data_quality_notes.join(" · ")}</p> : null}
        {hist.length >= 2 ? (
          <div>
            <h4 className="mb-1 text-xs font-medium text-muted">Verlauf (letzter Wert je Tag)</h4>
            <LineChart series={[{ label: "Score", data: hist }]} xType="time" yFormat={(v) => num(v, 0)} height={160} ariaLabel="Score-Verlauf" />
          </div>
        ) : null}
      </div>
    </Panel>
  );
}
