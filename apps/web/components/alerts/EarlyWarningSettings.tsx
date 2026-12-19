"use client";
/** Schwellen des regelbasierten Frühwarnsystems (GET/PUT /v1/alerts/settings → early_warning). */
import { useState } from "react";

import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { Panel } from "@/components/ui/Panel";
import { ErrorState, Loading } from "@/components/ui/States";
import { Toggle } from "@/components/ui/Toggle";
import { errorMessage, useApi, useApiMutation } from "@/lib/api";
import type { AlertSettings, EarlyWarningSettings as EW } from "@/lib/types/alerts";

import { numInput, parseNum } from "./shared";

const NUMERIC: { key: keyof EW; label: string; hint: string }[] = [
  { key: "index_drop_pct", label: "Indexeinbruch (%)", hint: "Tagesverlust eines Index; doppelte Schwelle = kritisch" },
  { key: "volatility_level", label: "Volatilitätsniveau", hint: "z. B. VIX/VSTOXX über diesem Wert" },
  { key: "volatility_jump_pct", label: "Volatilitätssprung (%)", hint: "Anstieg gegenüber Vortag" },
  { key: "breadth_decline_pct", label: "Breiteneinbruch (%)", hint: "Anteil fallender Aktien" },
  { key: "breadth_min_count", label: "Mindestanzahl Aktien", hint: "für die Breitenprüfung (gültige Kurse)" },
  { key: "yield_jump_bp", label: "Renditesprung (Bp.)", hint: "Änderung einer Anleiherendite gegenüber Vortag" },
  { key: "position_move_pct", label: "Portfolio-Position (%)", hint: "Tagesbewegung einer gehaltenen Position" },
];

export function EarlyWarningSettings() {
  const q = useApi<AlertSettings>("/v1/alerts/settings");
  if (q.isLoading) return <Loading rows={4} />;
  if (q.isError || !q.data) return <ErrorState error={q.error} retry={() => void q.refetch()} />;
  return <EwForm initial={q.data.early_warning} />;
}

function EwForm({ initial }: { initial: EW }) {
  const [enabled, setEnabled] = useState(initial.enabled);
  const [stale, setStale] = useState(initial.stale_check);
  const [dead, setDead] = useState(initial.dead_jobs);
  const [vals, setVals] = useState<Record<string, string>>(() =>
    Object.fromEntries(NUMERIC.map((n) => [n.key, numInput(initial[n.key] as number)])),
  );
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState(false);
  const m = useApiMutation<{ early_warning: Partial<EW> }>("PUT", "/v1/alerts/settings", { invalidate: ["/v1/alerts/settings"] });

  function save() {
    setErr(null);
    setOk(false);
    const body: Record<string, unknown> = { enabled, stale_check: stale, dead_jobs: dead };
    for (const n of NUMERIC) {
      const v = parseNum(vals[n.key]);
      if (v === null) return setErr(`${n.label}: Zahl erwartet.`);
      body[n.key] = v;
    }
    m.mutate({ early_warning: body as Partial<EW> }, { onSuccess: () => setOk(true), onError: (e) => setErr(errorMessage(e)) });
  }

  return (
    <Panel title="Frühwarnsystem">
      <div className="space-y-4">
        <Toggle
          checked={enabled}
          onChange={setEnabled}
          label="Frühwarnsystem aktiv"
          description="Regelbasiert, alle 5 Minuten; nur gültige, nicht veraltete Daten. Jede Warnung höchstens einmal je Tag und Stufe."
        />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {NUMERIC.map((n) => (
            <Field key={n.key} label={n.label} hint={n.hint}>
              <Input inputMode="decimal" value={vals[n.key]} onChange={(e) => setVals((v) => ({ ...v, [n.key]: e.target.value }))} />
            </Field>
          ))}
        </div>
        <Toggle checked={stale} onChange={setStale} label="Veraltete Kurse melden" description="Für Watchlist-, Portfolio- und Indexwerte (Kategorie Daten)." />
        <Toggle checked={dead} onChange={setDead} label="Systemereignisse melden" description="Endgültig fehlgeschlagene Jobs und Datenquarantäne." />
        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={save} loading={m.isPending}>
            Frühwarnsystem speichern
          </Button>
          {err ? (
            <span role="alert" className="text-sm text-down">
              {err}
            </span>
          ) : ok ? (
            <span role="status" className="text-sm text-up">
              Gespeichert.
            </span>
          ) : null}
        </div>
      </div>
    </Panel>
  );
}
