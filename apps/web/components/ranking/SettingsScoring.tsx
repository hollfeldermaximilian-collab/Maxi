"use client";
/** Slot /einstellungen: Score-Gewichte und Coverage-Schwelle; jede Änderung erzeugt eine neue Modellversion. */
import { useMemo, useState } from "react";

import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { Field } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { Panel } from "@/components/ui/Panel";
import { ErrorState, Loading } from "@/components/ui/States";
import { errorMessage, useApi, useApiMutation } from "@/lib/api";
import { fmtDateTime, fmtNumber } from "@/lib/format";
import { isAdmin, useSession } from "@/lib/session";
import type { ScoreVersion, WeightsResponse } from "@/lib/types/ranking";

export function SettingsScoring() {
  const session = useSession();
  const admin = isAdmin(session);
  const w = useApi<WeightsResponse>("/v1/scores/weights");
  const v = useApi<{ items: ScoreVersion[] }>("/v1/scores/versions");
  const [draftEdit, setDraft] = useState<Record<string, string> | null>(null);
  const [covEdit, setCov] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const m = useApiMutation<{ weights: Record<string, number>; min_coverage: number; note?: string }, { version: string; created: boolean }>(
    "PUT",
    "/v1/scores/weights",
    { invalidate: ["/v1/scores", "/v1/rankings"] },
  );

  // Ohne eigene Änderung gilt der Serverstand (nach dem Speichern neu geladen).
  const draft = useMemo<Record<string, string>>(
    () => draftEdit ?? (w.data ? Object.fromEntries(Object.entries(w.data.weights).map(([k, x]) => [k, String(x)])) : {}),
    [draftEdit, w.data],
  );
  const cov = covEdit ?? (w.data ? String(Math.round(w.data.min_coverage * 100)) : "70");

  const parsed = useMemo(() => {
    const out: Record<string, number> = {};
    let ok = true;
    for (const [k, x] of Object.entries(draft)) {
      const n = Number(x.replace(",", "."));
      if (!Number.isFinite(n) || n < 0 || n > 1000) ok = false;
      out[k] = n;
    }
    return { out, ok, sum: Object.values(out).reduce((a, b) => a + (Number.isFinite(b) ? b : 0), 0) };
  }, [draft]);
  const covNum = Number(cov.replace(",", "."));
  const covOk = Number.isFinite(covNum) && covNum > 0 && covNum <= 100;

  if (w.isLoading) return <Panel title="Bewertung"><Loading rows={6} /></Panel>;
  if (w.isError) return <Panel title="Bewertung"><ErrorState error={w.error} retry={() => w.refetch()} /></Panel>;
  const data = w.data;
  if (!data) return null;

  const verCols: Column<ScoreVersion>[] = [
    { key: "v", header: "Version", cell: (r) => <span className="num font-medium">{r.version}</span> },
    { key: "s", header: "Status", cell: (r) => <Badge tone={r.status === "champion" ? "positive" : "neutral"}>{r.status === "champion" ? "aktiv" : r.status}</Badge> },
    { key: "c", header: "Erstellt", cell: (r) => <span className="num text-xs">{fmtDateTime(r.created_at)}</span>, hideBelow: "sm" },
    {
      key: "d",
      header: "Änderungen",
      cell: (r) => (
        <span className="text-xs text-muted">
          {r.comparison?.changes?.length
            ? r.comparison.changes.map((c) => `${c.param}: ${String(c.old)} → ${String(c.new)}`).join(", ")
            : r.note ?? "–"}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <Panel
        title="Score-Gewichte"
        actions={
          <span className="flex items-center gap-2 text-xs text-muted">
            Aktive Version <Badge tone="neutral">{data.version ?? "–"}</Badge>
          </span>
        }
        footer={<p className="text-xs text-faint">{data.note} Der Score ist keine Erfolgswahrscheinlichkeit.</p>}
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            m.mutate({ weights: parsed.out, min_coverage: covNum / 100, note: note || undefined });
          }}
        >
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {data.factors.map((f) => {
              const share = parsed.sum > 0 ? ((parsed.out[f.key] ?? 0) / parsed.sum) * 100 : 0;
              return (
                <Field key={f.key} label={f.label} hint={`${fmtNumber(share, 1)} % Anteil`} htmlFor={`w-${f.key}`}>
                  <Input
                    id={`w-${f.key}`}
                    inputMode="decimal"
                    className="num h-9"
                    value={draft[f.key] ?? ""}
                    disabled={!admin}
                    onChange={(e) => setDraft({ ...draft, [f.key]: e.target.value })}
                  />
                </Field>
              );
            })}
          </div>
          <div className="grid gap-3 sm:grid-cols-[12rem_1fr_auto] sm:items-end">
            <Field label="Mindestabdeckung (%)" hint="darunter nicht ranglistenfähig" htmlFor="w-cov" error={!covOk ? "1–100" : undefined}>
              <Input id="w-cov" inputMode="decimal" className="num h-9" value={cov} disabled={!admin} onChange={(e) => setCov(e.target.value)} />
            </Field>
            <Field label="Notiz zur Version" htmlFor="w-note">
              <Input id="w-note" className="h-9" value={note} maxLength={500} disabled={!admin} onChange={(e) => setNote(e.target.value)} />
            </Field>
            <Button type="submit" loading={m.isPending} disabled={!admin || !parsed.ok || parsed.sum <= 0 || !covOk}>
              Als neue Version speichern
            </Button>
          </div>
          {!admin ? <p className="text-xs text-muted">Nur Administratoren können Gewichte ändern.</p> : null}
          {m.isError ? <p role="alert" className="text-sm text-down">{errorMessage(m.error)}</p> : null}
          {m.isSuccess ? (
            <p role="status" className="text-sm text-up">
              {m.data.created ? `Neue Version ${m.data.version} aktiv` : `Version ${m.data.version} reaktiviert`} – Scores werden neu berechnet.
            </p>
          ) : null}
        </form>
      </Panel>
      <Panel title="Modellversionen">
        {v.isLoading ? <Loading rows={3} /> : v.isError ? <ErrorState error={v.error} retry={() => v.refetch()} /> : (
          <DataTable caption="Score-Modellversionen" columns={verCols} rows={v.data?.items ?? []} rowKey="id" dense />
        )}
      </Panel>
    </div>
  );
}
