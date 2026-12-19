"use client";
/** Nachvollzug eines Alarms: Regel, Werte beim Auslösen, Datenzeit/Provenienz, Zustellungen. */
import { useQueryClient } from "@tanstack/react-query";
import { RotateCw } from "lucide-react";
import { useEffect, useRef } from "react";

import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { CredibilityBadge } from "@/components/ui/CredibilityBadge";
import { InstrumentLink } from "@/components/ui/InstrumentLink";
import { KeyValue } from "@/components/ui/KeyValue";
import { SourceList, type Source } from "@/components/ui/SourceList";
import { ErrorState, Loading } from "@/components/ui/States";
import { api, keyMatches, useApi, useApiMutation } from "@/lib/api";
import { fmtDateTime, fmtNumber, fmtRelative, fmtTime } from "@/lib/format";
import type { AlertDetail as AlertDetailT, AlertSource, DeliveryView } from "@/lib/types/alerts";

import {
  CategoryBadge,
  CHANNEL_LABEL,
  DeliveryBadge,
  fmtCooldown,
  isManaged,
  PriorityBadge,
  ruleSummary,
} from "./shared";

const FRESHNESS_LABEL: Record<string, string> = {
  live: "Live",
  verzoegert: "Verzögert",
  schluss: "Schlusskurs",
  veraltet: "Veraltet",
  keine_quelle: "Keine Quelle",
  demo: "Demo",
};

export function AlertDetail({ id, onEditRule }: { id: number; onEditRule?: (ruleId: number) => void }) {
  const qc = useQueryClient();
  const q = useApi<AlertDetailT>(`/v1/alerts/${id}`);
  const marked = useRef<number | null>(null);

  // Beim Öffnen als gelesen markieren (einmal je Alarm)
  useEffect(() => {
    const a = q.data;
    if (!a || a.read_at || marked.current === a.id) return;
    marked.current = a.id;
    api(`/v1/alerts/${a.id}/read`, { method: "POST" })
      .then(() => qc.invalidateQueries({ predicate: (x) => keyMatches(x.queryKey, ["/v1/alerts"]) }))
      .catch(() => undefined);
  }, [q.data, qc]);

  if (q.isLoading) return <Loading rows={6} />;
  if (q.isError || !q.data) return <ErrorState error={q.error} retry={() => void q.refetch()} />;
  const a = q.data;
  const obs = a.data?.observation ?? {};
  const details = (obs.details ?? {}) as Record<string, unknown> & { sources?: AlertSource[] };
  const newsSources = (details.sources ?? []) as AlertSource[];
  const provenance: Source[] = obs.provider
    ? [{ label: `Daten: ${obs.provider}${obs.license ? ` (Lizenz ${obs.license})` : ""}`, as_of: obs.data_time ?? null, kind: null }]
    : [];
  const snapshot = a.data?.rule;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <PriorityBadge priority={a.priority} />
        <CategoryBadge category={a.category} />
        {a.data?.test ? <Badge tone="info">Testnachricht</Badge> : null}
        <span className="text-xs text-muted" title={fmtDateTime(a.created_at)}>
          {fmtRelative(a.created_at)}
        </span>
        {a.instrument_id && a.ticker ? <InstrumentLink id={a.instrument_id} ticker={a.ticker} name={a.name} /> : null}
      </div>
      <p className="whitespace-pre-line text-sm text-fg">{a.message}</p>

      {newsSources.some((s) => s.credibility_label || s.credibility !== undefined) ? (
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
          <span>Seriosität:</span>
          {newsSources.map((s, i) => (
            <CredibilityBadge key={`${s.label}-${i}`} score={s.credibility ?? null} label={s.credibility_label ?? undefined} />
          ))}
        </div>
      ) : null}

      <section aria-label="Werte beim Auslösen" className="border-t border-line pt-3">
        <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-muted">Werte beim Auslösen</h3>
        <KeyValue
          items={[
            { label: "Ausgelöst", value: fmtDateTime(a.created_at) },
            { label: "Datenzeit", value: obs.data_time ? fmtDateTime(obs.data_time) : "–" },
            { label: "Datenstatus", value: obs.freshness ? (FRESHNESS_LABEL[obs.freshness] ?? obs.freshness) : "–" },
            { label: "Wert", value: obs.value !== undefined && obs.value !== null ? fmtNumber(obs.value, 4) : "–" },
            ...(typeof details.threshold === "number" ? [{ label: "Schwelle", value: fmtNumber(details.threshold as number, 4) }] : []),
            ...(typeof details.reference_price === "number"
              ? [{ label: "Referenzkurs", value: `${fmtNumber(details.reference_price as number)} (${fmtDateTime(String(details.reference_time ?? ""))})` }]
              : []),
            ...(typeof details.delta === "number" ? [{ label: "Veränderung", value: fmtNumber(details.delta as number, 1) }] : []),
            ...(obs.issue ? [{ label: "Datenproblem", value: obs.issue }] : []),
          ]}
        />
        {provenance.length ? (
          <div className="mt-3">
            <SourceList sources={provenance} title="Datenherkunft" />
          </div>
        ) : null}
        {newsSources.length ? (
          <div className="mt-3">
            <SourceList sources={newsSources.map((s) => ({ ...s, kind: null }))} title="Quellen" />
          </div>
        ) : null}
      </section>

      <section aria-label="Regel" className="border-t border-line pt-3">
        <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-muted">Regel</h3>
        {a.rule ? (
          <div className="space-y-2 text-sm">
            <p>
              <span className="font-medium">{a.rule.kind_label}:</span> {ruleSummary(a.rule)}
            </p>
            <p className="text-xs text-muted">
              Abkühlzeit {fmtCooldown(a.rule.cooldown_minutes)} · Kanäle {a.rule.channels.map((c) => CHANNEL_LABEL[c] ?? c).join(", ")} ·{" "}
              {a.rule.active ? "aktiv" : "deaktiviert"}
              {isManaged(a.rule) ? " · von Watchlist verwaltet" : ""}
            </p>
            {snapshot && (snapshot.threshold !== a.rule.threshold || snapshot.direction !== a.rule.direction) ? (
              <p className="text-xs text-warn">
                Beim Auslösen galt: Schwelle {fmtNumber(snapshot.threshold ?? null, 4)}, Richtung {snapshot.direction ?? "–"}.
              </p>
            ) : null}
            <div className="flex flex-wrap gap-2">
              <RuleActiveButton ruleId={a.rule.id} active={a.rule.active} />
              {onEditRule ? (
                <Button size="sm" variant="secondary" onClick={() => onEditRule(a.rule!.id)}>
                  Regel bearbeiten
                </Button>
              ) : null}
            </div>
          </div>
        ) : a.rule_deleted ? (
          <p className="text-sm text-muted">Die auslösende Regel wurde inzwischen gelöscht.</p>
        ) : (
          <p className="text-sm text-muted">
            {a.category === "system" || a.kind.startsWith("fw_") ? "Frühwarnsystem bzw. Systemereignis (keine Einzelregel)." : "Ohne Regel ausgelöst."}
          </p>
        )}
      </section>

      <section aria-label="Zustellungen" className="border-t border-line pt-3">
        <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-muted">Zustellung</h3>
        <ul className="divide-y divide-line text-sm">
          {a.deliveries.map((d) => (
            <DeliveryRow key={d.id} d={d} />
          ))}
        </ul>
      </section>
    </div>
  );
}

function RuleActiveButton({ ruleId, active }: { ruleId: number; active: boolean }) {
  const m = useApiMutation<{ active: boolean }>("PUT", `/v1/alerts/rules/${ruleId}`, { invalidate: ["/v1/alerts", "/v1/watchlists"] });
  return (
    <Button size="sm" variant={active ? "danger" : "secondary"} loading={m.isPending} onClick={() => m.mutate({ active: !active })}>
      {active ? "Regel deaktivieren" : "Regel aktivieren"}
    </Button>
  );
}

function DeliveryRow({ d }: { d: DeliveryView }) {
  const retry = useApiMutation<null>("POST", `/v1/alerts/deliveries/${d.id}/retry`, { invalidate: ["/v1/alerts"] });
  const canRetry = d.channel !== "intern" && (d.status === "fehler" || d.status === "offen");
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 py-2">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <DeliveryBadge d={d} />
        <span className="text-xs text-muted">
          {d.attempts ? `${d.attempts} Versuch${d.attempts === 1 ? "" : "e"}` : "kein Versuch"}
          {d.sent_at ? ` · ${fmtDateTime(d.sent_at)}` : ""}
          {d.status === "offen" && d.next_attempt_at ? ` · nächster Versuch ${fmtTime(d.next_attempt_at)}` : ""}
        </span>
        {d.last_error ? <span className="text-xs text-warn">{d.last_error}</span> : null}
      </div>
      {canRetry ? (
        <Button size="sm" variant="ghost" loading={retry.isPending} onClick={() => retry.mutate(null)}>
          <RotateCw className="size-3.5" aria-hidden /> Erneut senden
        </Button>
      ) : null}
    </li>
  );
}
