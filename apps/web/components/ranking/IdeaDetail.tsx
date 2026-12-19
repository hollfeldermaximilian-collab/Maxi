"use client";
import { useState } from "react";

import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Disclaimer } from "@/components/ui/Disclaimer";
import { Field } from "@/components/ui/Field";
import { FreshnessBadge } from "@/components/ui/FreshnessBadge";
import { InstrumentLink } from "@/components/ui/InstrumentLink";
import { KeyValue } from "@/components/ui/KeyValue";
import { ScoreBadge } from "@/components/ui/ScoreBadge";
import { Select } from "@/components/ui/Select";
import { SourceList, type Source } from "@/components/ui/SourceList";
import { ErrorState, Loading } from "@/components/ui/States";
import { Textarea } from "@/components/ui/Textarea";
import { errorMessage, useApi, useApiMutation } from "@/lib/api";
import { fmtDate, fmtDateTime, fmtMoney, fmtPct, fmtPrice } from "@/lib/format";
import type { IdeaData, IdeaDetail as IdeaDetailT, IdeaStatus } from "@/lib/types/ranking";

import { IdeaStatusBadge, num, pct01, PredictionStatusBadge, RiskBadge } from "./shared";

const MANUAL: Partial<Record<IdeaStatus, { value: IdeaStatus; label: string }[]>> = {
  aktiv: [
    { value: "in_pruefung", label: "in Prüfung setzen" },
    { value: "zurueckgezogen", label: "zurückziehen" },
  ],
  in_pruefung: [
    { value: "aktiv", label: "aktivieren" },
    { value: "zurueckgezogen", label: "zurückziehen" },
  ],
};

function range(r: { low: number | null; high: number | null } | undefined, ccy: string | null | undefined): string {
  if (!r || r.low === null || r.high === null) return "–";
  return `${fmtPrice(r.low, ccy)} – ${fmtPrice(r.high, ccy)}`;
}

function Drivers({ title, items, tone }: { title: string; items: string[]; tone: "up" | "down" }) {
  return (
    <div>
      <h4 className={`mb-1 text-xs font-medium ${tone === "up" ? "text-up" : "text-down"}`}>{title}</h4>
      {items.length ? (
        <ul className="list-disc space-y-0.5 pl-4 text-sm">
          {items.map((d, i) => (
            <li key={i}>{d}</li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-faint">keine</p>
      )}
    </div>
  );
}

/** Inhalt einer Ideenversion (aktuell oder historisch, unverändert gespeichert). */
export function IdeaContent({ d }: { d: IdeaData }) {
  const ccy = d.instrument?.currency;
  const prob = d.probability;
  const sources: Source[] = (d.sources ?? []).map((s) => ({
    label: s.label,
    url: s.url ?? null,
    as_of: s.as_of ?? null,
    kind: s.kind === "meinung" ? "meinung" : s.kind === "kennzahl" || s.kind === "kurs" ? "fakt" : null,
    credibility: s.credibility ?? null,
    credibility_label: s.credibility_label ?? null,
  }));
  return (
    <div className="space-y-5">
      <p className="text-sm">{d.thesis}</p>
      <KeyValue
        columns={3}
        items={[
          { label: "Kurs bei Erstellung", value: <span className="num">{fmtPrice(d.price, ccy)}</span>, hint: d.price_time ? fmtDateTime(d.price_time) : undefined },
          { label: "Einstiegszone", value: <span className="num">{range(d.entry_zone, ccy)}</span>, hint: d.entry_status ?? undefined },
          { label: "Zielspanne (modelliert)", value: <span className="num">{range(d.target_range, ccy)}</span>, hint: d.target_range?.basis?.join(" · ") },
          { label: "Stopspanne", value: <span className="num">{range(d.stop_range, ccy)}</span>, hint: d.stop_range?.basis?.join(" · ") },
          { label: "Horizont", value: d.horizon_label, hint: d.expires_at ? `bis ${fmtDate(d.expires_at)}` : undefined },
          { label: "CRV", value: <span className="num">{num(d.crv, 2)}</span>, hint: `${d.crv_note}; ungünstigster Fall ${num(d.crv_worst_case, 2)}` },
        ]}
      />
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <ScoreBadge score={d.score?.total ?? null} rating={d.score?.rating} />
        <RiskBadge risk={d.risk} />
        <Badge tone="neutral">Konfidenz {pct01(d.score?.confidence)}</Badge>
        <Badge tone="neutral">Abdeckung {pct01(d.score?.coverage)}</Badge>
        <Badge tone="neutral">Datenqualität {pct01(d.score?.data_quality)}</Badge>
        <FreshnessBadge freshness={d.freshness} />
        <span className="text-faint">Modell {d.score?.score_version}</span>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Drivers title="Positive Treiber" items={d.drivers_pos ?? []} tone="up" />
        <Drivers title="Negative Treiber und Lücken" items={d.drivers_neg ?? []} tone="down" />
      </div>
      <div>
        <h4 className="mb-2 text-xs font-medium text-muted">Szenarien</h4>
        <div className="grid gap-3 sm:grid-cols-3">
          {(d.scenarios ?? []).map((s) => (
            <div key={s.name} className="rounded-md border border-line p-3">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-sm font-medium">{s.label}</span>
                <span className={`num text-xs ${s.name === "bull" ? "text-up" : s.name === "bear" ? "text-down" : "text-muted"}`}>
                  {fmtPct(s.return_low, 1)} bis {fmtPct(s.return_high, 1)}
                </span>
              </div>
              <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs text-muted">
                {s.assumptions.map((a, i) => (
                  <li key={i}>{a}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <p className="mt-2 text-xs text-faint">
          {prob?.status === "kalibriert" && prob.probability !== null && prob.probability !== undefined
            ? `Trefferquote vergleichbarer Ideen (kalibriert): ${pct01(prob.probability)}${prob.ci95 ? ` (95 %-Intervall ${pct01(prob.ci95[0])}–${pct01(prob.ci95[1])})` : ""}`
            : `Wahrscheinlichkeit: nicht kalibriert${prob?.hint ? ` – ${prob.hint}` : ""}`}
        </p>
      </div>
      <div>
        <h4 className="mb-1 text-xs font-medium text-muted">Invalidierung</h4>
        <ul className="list-disc space-y-0.5 pl-4 text-sm">
          {(d.invalidation ?? []).map((x, i) => (
            <li key={i}>{x}</li>
          ))}
        </ul>
      </div>
      {d.reference_position ? (
        <p className="text-xs text-muted">
          Referenzposition (Referenzdepot, Risikobudget {fmtMoney(d.reference_position.risk_budget)}, ohne Hebel):{" "}
          {d.reference_position.shares} Stück · {fmtMoney(d.reference_position.position_value_base)} · Verlust bis Stop{" "}
          {fmtMoney(d.reference_position.loss_at_stop)}
        </p>
      ) : null}
      {d.risk_check?.issues?.length ? (
        <div className="rounded-md border border-warn/40 bg-warn-soft p-2 text-xs text-warn">
          <p className="font-medium">Risikoprüfung vor Veröffentlichung</p>
          <ul className="list-disc pl-4">
            {d.risk_check.issues.map((i, k) => (
              <li key={k}>{i.message ?? JSON.stringify(i)}</li>
            ))}
          </ul>
        </div>
      ) : null}
      <SourceList sources={sources} title="Quellen und Evidenz" />
    </div>
  );
}

function StatusChange({ idea }: { idea: IdeaDetailT }) {
  const opts = MANUAL[idea.status] ?? [];
  const [to, setTo] = useState<string>(opts[0]?.value ?? "");
  const [reason, setReason] = useState("");
  const m = useApiMutation<{ status: string; reason: string }>("POST", `/v1/ideas/${idea.id}/status`, {
    invalidate: ["/v1/ideas", `/v1/ideas/${idea.id}`],
  });
  if (!opts.length) return <p className="text-xs text-faint">Abgeschlossene Ideen werden nicht reaktiviert.</p>;
  return (
    <form
      className="grid gap-2 sm:grid-cols-[12rem_1fr_auto] sm:items-end"
      onSubmit={(e) => {
        e.preventDefault();
        m.mutate({ status: to, reason }, { onSuccess: () => setReason("") });
      }}
    >
      <Field label="Status ändern">
        <Select options={opts} value={to} onChange={(e) => setTo(e.target.value)} />
      </Field>
      <Field label="Begründung" error={m.isError ? errorMessage(m.error) : undefined}>
        <Textarea rows={1} value={reason} onChange={(e) => setReason(e.target.value)} minLength={3} maxLength={500} required />
      </Field>
      <Button type="submit" variant="secondary" loading={m.isPending} disabled={reason.trim().length < 3}>
        Speichern
      </Button>
    </form>
  );
}

/** Detailansicht einer Idee mit allen unveränderlichen Versionen, Statusverlauf und Prognosen. */
export function IdeaDetail({ id }: { id: number }) {
  const q = useApi<IdeaDetailT>(`/v1/ideas/${id}`);
  const [ver, setVer] = useState<number | null>(null);
  if (q.isLoading) return <Loading rows={8} />;
  if (q.isError) return <ErrorState error={q.error} retry={() => q.refetch()} />;
  const idea = q.data;
  if (!idea) return null;
  const shown = ver === null ? idea.versions[idea.versions.length - 1] : idea.versions.find((v) => v.version === ver);
  const inst = shown?.data?.instrument;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        {inst ? <InstrumentLink id={inst.id} ticker={inst.ticker} name={inst.name} /> : null}
        <IdeaStatusBadge status={idea.status} />
        <Badge tone="neutral">{idea.list_label}</Badge>
        <Badge tone="neutral">{idea.horizon_label}</Badge>
        {idea.status_reason ? <span className="text-xs text-muted">{idea.status_reason}</span> : null}
      </div>
      {idea.versions.length > 1 ? (
        <label className="flex items-center gap-2 text-xs text-muted">
          Version
          <Select
            aria-label="Version wählen"
            className="w-64"
            value={String(shown?.version ?? "")}
            onChange={(e) => setVer(Number(e.target.value))}
            options={[...idea.versions].reverse().map((v) => ({
              value: String(v.version),
              label: `V${v.version} · ${fmtDateTime(v.created_at)}${v.version === idea.current_version ? " (aktuell)" : ""}`,
            }))}
          />
        </label>
      ) : null}
      {shown ? <IdeaContent d={shown.data} /> : <p className="text-sm text-muted">Keine Version vorhanden.</p>}
      <StatusChange idea={idea} />
      <details className="text-xs">
        <summary className="cursor-pointer select-none text-muted">Statusverlauf ({idea.status_events.length})</summary>
        <ul className="mt-2 space-y-1">
          {idea.status_events.map((e, i) => (
            <li key={i} className="flex flex-wrap gap-2">
              <span className="num text-faint">{fmtDateTime(e.ts)}</span>
              <span>
                {e.from ? `${e.from} → ` : ""}
                {e.to}
              </span>
              <span className="text-muted">{e.reason}</span>
              <span className="text-faint">({e.actor})</span>
            </li>
          ))}
        </ul>
      </details>
      <details className="text-xs">
        <summary className="cursor-pointer select-none text-muted">Archivierte Prognosen ({idea.predictions.length})</summary>
        <ul className="mt-2 space-y-1">
          {idea.predictions.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-2">
              <PredictionStatusBadge status={p.status} />
              <span>V{String(p.expectation?.version ?? "?")}</span>
              <span className="text-faint">fällig {fmtDate(p.due_at)}</span>
              {p.outcome?.return_pct !== undefined ? <span className="num">{fmtPct(p.outcome.return_pct, 1)}</span> : null}
            </li>
          ))}
        </ul>
      </details>
      <Disclaimer kind="prognose" />
    </div>
  );
}
