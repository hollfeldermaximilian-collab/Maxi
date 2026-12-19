"use client";
/** KI & Budget: Modell, Aufwand, Tagesbudget; Monatsgrenzen, Kategorien und Fixkosten (Hosting/Speicher). */
import { Badge, ErrorState, Field, Input, KeyValue, Loading, Panel, Select, Toggle } from "@/components/ui";
import { useApi } from "@/lib/api";
import { fmtMoney } from "@/lib/format";
import type { BudgetSettings, BudgetStatus, LlmSettings } from "@/lib/types/platform";

import { useCanAdmin, useSetting } from "../hooks";
import { AdminOnlyNote, NumberInput, SaveBar } from "./fields";

const EFFORTS = [
  { value: "low", label: "niedrig (günstig, schnell)" },
  { value: "medium", label: "mittel" },
  { value: "high", label: "hoch" },
  { value: "xhigh", label: "sehr hoch" },
  { value: "max", label: "maximal (teuer)" },
];

const CATEGORY_LABELS: Record<string, string> = { daten: "Datenanbieter", ki: "KI", hosting: "Hosting", speicher: "Speicher" };
const usd = (v: number | null | undefined) => fmtMoney(v ?? null, "USD");

function LlmPanel() {
  const canAdmin = useCanAdmin();
  const s = useSetting<LlmSettings>("llm");
  if (s.query.isPending) return <Panel title="KI"><Loading rows={4} /></Panel>;
  if (s.query.isError) return <Panel title="KI"><ErrorState error={s.query.error} retry={() => void s.query.refetch()} /></Panel>;
  const d = s.draft;
  if (!d) return null;
  const disabled = !canAdmin;
  const set = (p: Partial<LlmSettings>) => s.setDraft({ ...d, ...p });
  const modelOk = /^claude-[a-z0-9-]+$/.test(d.model);
  return (
    <Panel title="KI-Analysen">
      <div className="flex max-w-2xl flex-col gap-4 pb-4">
        {!canAdmin ? <AdminOnlyNote /> : null}
        <Toggle checked={d.enabled} onChange={(v) => set({ enabled: v })} disabled={disabled} label="KI-Funktionen aktiv"
          description="Ohne KI bleiben Daten, Scores und Alarme verfügbar; KI-Texte und der Assistent entfallen." />
        <Field label="Modell" htmlFor="llm-model" error={modelOk ? undefined : "Modellkennung muss mit „claude-“ beginnen"}
          hint="Modellkennung des Anbieters. Der Schlüssel wird unter „Datenquellen & Schlüssel“ hinterlegt.">
          <Input id="llm-model" className="max-w-xs font-mono" value={d.model} disabled={disabled} onChange={(e) => set({ model: e.target.value.trim() })} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Aufwand für Analysen" htmlFor="llm-ea">
            <Select id="llm-ea" options={EFFORTS} value={d.effort_analysis} disabled={disabled} onChange={(e) => set({ effort_analysis: e.target.value })} />
          </Field>
          <Field label="Aufwand für den Assistenten" htmlFor="llm-es">
            <Select id="llm-es" options={EFFORTS} value={d.effort_assistant} disabled={disabled} onChange={(e) => set({ effort_assistant: e.target.value })} />
          </Field>
        </div>
        <Field label="Tagesbudget KI" htmlFor="llm-day" hint="Obergrenze der geschätzten KI-Kosten pro Tag.">
          <NumberInput id="llm-day" value={d.daily_budget_usd} min={0} step={0.5} unit="USD" disabled={disabled} onChange={(v) => set({ daily_budget_usd: Math.max(0, v) })} />
        </Field>
        <Toggle checked={d.classify_news} onChange={(v) => set({ classify_news: v })} disabled={disabled} label="Nachrichten per KI einordnen" />
        <Toggle checked={d.narratives} onChange={(v) => set({ narratives: v })} disabled={disabled} label="Marktberichte und Erklärtexte erzeugen" />
        <SaveBar onSave={() => void s.save(d)} onReset={() => void s.reset()} saving={s.saving} error={s.error} savedAt={s.savedAt} disabled={disabled || !modelOk} />
      </div>
    </Panel>
  );
}

function BudgetPanel() {
  const canAdmin = useCanAdmin();
  const s = useSetting<BudgetSettings>("budget");
  const status = useApi<{ total: BudgetStatus }>("/v1/admin/budget", { enabled: canAdmin });
  if (s.query.isPending) return <Panel title="Budget"><Loading rows={4} /></Panel>;
  if (s.query.isError) return <Panel title="Budget"><ErrorState error={s.query.error} retry={() => void s.query.refetch()} /></Panel>;
  const d = s.draft;
  if (!d) return null;
  const disabled = !canAdmin;
  const fixed = d.fixed_costs ?? {};
  const softOk = d.monthly_soft_usd <= d.monthly_hard_usd;
  const st = status.data?.total;
  return (
    <Panel
      title="Monatsbudget"
      actions={
        st ? (
          <Badge tone={st.state === "ok" ? "positive" : st.state === "soft" ? "warning" : "negative"}>
            {st.state === "ok" ? "im Rahmen" : st.state === "soft" ? "weiche Grenze erreicht" : "harte Grenze erreicht"}
          </Badge>
        ) : null
      }
    >
      <div className="flex max-w-3xl flex-col gap-4 pb-4">
        {!canAdmin ? <AdminOnlyNote /> : null}
        {st ? (
          <KeyValue
            columns={3}
            items={[
              { label: `Verbraucht (${st.month.slice(0, 7)})`, value: usd(st.spent_usd) },
              ...Object.entries(st.breakdown).map(([k, v]) => ({
                label: CATEGORY_LABELS[k] ?? k,
                value: usd(v),
                hint: st.limits[k] !== undefined ? `Grenze ${usd(st.limits[k])}` : undefined,
              })),
            ]}
          />
        ) : null}
        <p className="text-sm text-muted">
          Bei der weichen Grenze werden teure Analysen reduziert, bei der harten Grenze werden kostenpflichtige Abrufe
          gestoppt. Kosten für Datenanbieter und KI werden aus der Nutzung geschätzt; Hosting und Speicher als feste
          Monatskosten eingetragen.
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Weiche Grenze" htmlFor="b-soft" error={softOk ? undefined : "Darf die harte Grenze nicht übersteigen"}>
            <NumberInput id="b-soft" value={d.monthly_soft_usd} min={0} step={1} unit="USD / Monat" disabled={disabled}
              onChange={(v) => s.setDraft({ ...d, monthly_soft_usd: Math.max(0, v) })} />
          </Field>
          <Field label="Harte Grenze" htmlFor="b-hard">
            <NumberInput id="b-hard" value={d.monthly_hard_usd} min={0} step={1} unit="USD / Monat" disabled={disabled}
              onChange={(v) => s.setDraft({ ...d, monthly_hard_usd: Math.max(0, v) })} />
          </Field>
        </div>
        <fieldset className="grid gap-4 sm:grid-cols-2">
          <legend className="mb-2 text-xs font-medium text-muted">Grenzen je Kategorie</legend>
          {Object.keys(CATEGORY_LABELS).map((k) => (
            <Field key={k} label={CATEGORY_LABELS[k]} htmlFor={`b-cat-${k}`}>
              <NumberInput id={`b-cat-${k}`} value={d.categories?.[k] ?? 0} min={0} step={1} unit="USD / Monat" disabled={disabled}
                onChange={(v) => s.setDraft({ ...d, categories: { ...d.categories, [k]: Math.max(0, v) } })} />
            </Field>
          ))}
        </fieldset>
        <fieldset className="grid gap-4 sm:grid-cols-2">
          <legend className="mb-2 text-xs font-medium text-muted">Feste Monatskosten</legend>
          <Field label="Hosting (Server)" htmlFor="b-fix-h">
            <NumberInput id="b-fix-h" value={fixed.hosting_usd ?? 0} min={0} step={1} unit="USD / Monat" disabled={disabled}
              onChange={(v) => s.setDraft({ ...d, fixed_costs: { ...fixed, hosting_usd: Math.max(0, v) } })} />
          </Field>
          <Field label="Speicher und Backups" htmlFor="b-fix-s">
            <NumberInput id="b-fix-s" value={fixed.speicher_usd ?? 0} min={0} step={1} unit="USD / Monat" disabled={disabled}
              onChange={(v) => s.setDraft({ ...d, fixed_costs: { ...fixed, speicher_usd: Math.max(0, v) } })} />
          </Field>
        </fieldset>
        <SaveBar
          onSave={async () => {
            if (await s.save(d)) void status.refetch();
          }}
          onReset={() => void s.reset()}
          saving={s.saving}
          error={s.error}
          savedAt={s.savedAt}
          disabled={disabled || !softOk}
        />
      </div>
    </Panel>
  );
}

export function AiBudgetTab() {
  return (
    <div className="flex flex-col gap-6">
      <LlmPanel />
      <BudgetPanel />
    </div>
  );
}
