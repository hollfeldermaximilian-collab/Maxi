"use client";
/** Einstellungen › Steuern: Steuerprofil je Depot und datierte Steuerregeln (Basiszins etc.). */
import { useState } from "react";

import { Badge, Button, DataTable, Dialog, Disclaimer, Empty, ErrorState, Field, Input, Loading, Panel, Select, Toggle, type Column } from "@/components/ui";
import { errorMessage, useApi, useApiMutation } from "@/lib/api";
import { fmtDate } from "@/lib/format";
import type { Holding, PortfolioBase, PortfolioDetail, TaxProfile, TaxRule, FundType } from "@/lib/types/portfolio";
import { FUND_TYPE_LABELS } from "@/lib/types/portfolio";

import { decInput, PF_INVALIDATE, usePortfolios } from "./shared";

const RULE_LABEL: Record<string, string> = {
  kapest_rate: "Kapitalertragsteuer",
  soli_rate: "Solidaritätszuschlag",
  sparer_pauschbetrag_single: "Sparer-Pauschbetrag (einzeln)",
  sparer_pauschbetrag_joint: "Sparer-Pauschbetrag (zusammen)",
  teilfreistellung_aktienfonds: "Teilfreistellung Aktienfonds",
  teilfreistellung_mischfonds: "Teilfreistellung Mischfonds",
  teilfreistellung_immobilienfonds: "Teilfreistellung Immobilienfonds",
  teilfreistellung_immobilienfonds_ausland: "Teilfreistellung Immobilienfonds Ausland",
  teilfreistellung_sonstige: "Teilfreistellung sonstige Fonds",
  basiszins: "Basiszins (Vorabpauschale)",
};

export function SettingsTax() {
  const list = usePortfolios();
  const [pid, setPid] = useState<number | null>(null);
  const items = list.data?.items ?? [];
  const selected = items.find((p) => p.id === pid) ?? items[0] ?? null;
  return (
    <div className="grid gap-8">
      <Panel title="Steuerprofil je Depot">
        {list.isError ? (
          <ErrorState error={list.error} retry={() => list.refetch()} />
        ) : !list.data ? (
          <Loading rows={3} />
        ) : !selected ? (
          <Empty title="Noch kein Depot angelegt" />
        ) : (
          <>
            {items.length > 1 ? (
              <Field label="Depot" htmlFor="tax-pf" className="mb-4 w-64">
                <Select id="tax-pf" value={String(selected.id)} onChange={(e) => setPid(Number(e.target.value))} options={items.map((p) => ({ value: String(p.id), label: p.name }))} />
              </Field>
            ) : null}
            <ProfileForm key={selected.id} portfolio={selected} />
          </>
        )}
      </Panel>
      <RulesEditor />
      <Disclaimer kind="steuer" />
    </div>
  );
}

function ProfileForm({ portfolio }: { portfolio: PortfolioBase }) {
  const p = portfolio.tax_profile ?? {};
  const [joint, setJoint] = useState(Boolean(p.joint));
  const [church, setChurch] = useState<NonNullable<TaxProfile["church_tax_rate"]>>(p.church_tax_rate ?? "0");
  const [used, setUsed] = useState(p.allowance_used_elsewhere ?? "");
  const [lossStocks, setLossStocks] = useState(p.loss_carryforward_stocks ?? "");
  const [lossGeneral, setLossGeneral] = useState(p.loss_carryforward_general ?? "");
  const [fundTypes, setFundTypes] = useState<Record<string, FundType>>(p.fund_types ?? {});
  const [saved, setSaved] = useState(false);
  const detail = useApi<PortfolioDetail>(`/v1/portfolio/${portfolio.id}`);
  const funds: Holding[] = (detail.data?.holdings ?? []).filter((h) => h.asset_class === "etf" || h.asset_class === "fund");
  const save = useApiMutation<object, PortfolioBase>("PUT", `/v1/portfolio/${portfolio.id}/tax-profile`, { invalidate: PF_INVALIDATE });
  const submit = () => {
    setSaved(false);
    save.mutate(
      {
        joint,
        church_tax_rate: church,
        allowance_used_elsewhere: decInput(used),
        loss_carryforward_stocks: decInput(lossStocks),
        loss_carryforward_general: decInput(lossGeneral),
        fund_types: fundTypes,
      },
      { onSuccess: () => setSaved(true) },
    );
  };
  return (
    <div className="grid gap-4">
      <Toggle checked={joint} onChange={setJoint} label="Zusammenveranlagung" description="Doppelter Sparer-Pauschbetrag (2.000 € ab 2023)" />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Kirchensteuer" htmlFor="tax-church">
          <Select
            id="tax-church"
            value={church}
            onChange={(e) => setChurch(e.target.value as NonNullable<TaxProfile["church_tax_rate"]>)}
            options={[
              { value: "0", label: "keine" },
              { value: "0.08", label: "8 % (Bayern, Baden-Württemberg)" },
              { value: "0.09", label: "9 % (übrige Länder)" },
            ]}
          />
        </Field>
        <Field label="Pauschbetrag anderweitig genutzt (€)" htmlFor="tax-used" hint="Freistellungsaufträge bei anderen Banken">
          <Input id="tax-used" inputMode="decimal" value={used} onChange={(e) => setUsed(e.target.value)} />
        </Field>
        <Field label="Verlustvortrag Aktien (€)" htmlFor="tax-loss-s" hint="zu Beginn des ersten erfassten Jahres">
          <Input id="tax-loss-s" inputMode="decimal" value={lossStocks} onChange={(e) => setLossStocks(e.target.value)} />
        </Field>
        <Field label="Verlustvortrag allgemein (€)" htmlFor="tax-loss-g">
          <Input id="tax-loss-g" inputMode="decimal" value={lossGeneral} onChange={(e) => setLossGeneral(e.target.value)} />
        </Field>
      </div>
      {funds.length ? (
        <div className="grid gap-2">
          <h3 className="text-sm font-medium">Fondsart für die Teilfreistellung</h3>
          {funds.map((h) => (
            <div key={h.instrument_id} className="flex flex-wrap items-center justify-between gap-3 text-sm">
              <span>
                {h.ticker} <span className="text-muted">{h.name}</span>
              </span>
              <Select
                aria-label={`Fondsart ${h.ticker}`}
                className="w-72"
                value={fundTypes[String(h.instrument_id)] ?? ""}
                onChange={(e) => {
                  const next = { ...fundTypes };
                  if (e.target.value) next[String(h.instrument_id)] = e.target.value as FundType;
                  else delete next[String(h.instrument_id)];
                  setFundTypes(next);
                }}
                options={[{ value: "", label: "aus Stammdaten / unbekannt" }, ...(Object.keys(FUND_TYPE_LABELS) as FundType[]).map((k) => ({ value: k, label: FUND_TYPE_LABELS[k] }))]}
              />
            </div>
          ))}
        </div>
      ) : null}
      <div className="flex items-center gap-3">
        <Button onClick={submit} loading={save.isPending}>
          Speichern
        </Button>
        {saved ? <span className="text-sm text-up" role="status">Gespeichert</span> : null}
        {save.isError ? <span className="text-sm text-down">{errorMessage(save.error)}</span> : null}
      </div>
    </div>
  );
}

function RulesEditor() {
  const rules = useApi<{ items: TaxRule[]; note: string }>("/v1/portfolio/tax/rules");
  const [edit, setEdit] = useState<Partial<TaxRule> | null>(null);
  const save = useApiMutation<object[], { items: TaxRule[] }>("PUT", "/v1/portfolio/tax/rules", { invalidate: PF_INVALIDATE });
  const year = new Date().getFullYear();
  const hasCurrentBasiszins = (rules.data?.items ?? []).some((r) => r.key === "basiszins" && r.valid_from.startsWith(String(year)));
  const columns: Column<TaxRule>[] = [
    { key: "key", header: "Regel", cell: (r) => RULE_LABEL[r.key] ?? r.key, sortValue: (r) => r.key },
    { key: "from", header: "Gültig ab", cell: (r) => <span className="num">{fmtDate(r.valid_from)}</span>, sortValue: (r) => r.valid_from },
    { key: "to", header: "bis", cell: (r) => <span className="num">{r.valid_to ? fmtDate(r.valid_to) : "–"}</span> },
    { key: "value", header: "Wert", align: "right", cell: (r) => <span className="num">{r.value}</span> },
    {
      key: "src",
      header: "Quelle",
      cell: (r) => (
        <span className="text-xs text-muted">
          {r.source}
          {r.note === "Voreinstellung" ? <Badge tone="neutral" className="ml-1">Voreinstellung</Badge> : null}
        </span>
      ),
      hideBelow: "md",
    },
    {
      key: "act",
      header: "",
      srHeader: "Aktionen",
      align: "right",
      cell: (r) => (
        <Button size="sm" variant="ghost" onClick={() => setEdit(r)}>
          Ändern
        </Button>
      ),
    },
  ];
  return (
    <Panel
      title="Steuerregeln (datiert)"
      actions={
        <Button size="sm" variant="secondary" onClick={() => setEdit({ key: "basiszins", valid_from: `${year}-01-01`, valid_to: `${year}-12-31`, value: "" })}>
          Basiszins eintragen
        </Button>
      }
    >
      {!hasCurrentBasiszins && rules.data ? (
        <p className="mb-3 rounded-md border border-warn/40 bg-warn-soft px-3 py-2 text-sm text-warn">
          Basiszins {year} nicht hinterlegt – bitte eintragen (Veröffentlichung des Bundesfinanzministeriums zu Jahresbeginn). Ohne Wert wird keine
          Vorabpauschale für {year} geschätzt.
        </p>
      ) : null}
      {rules.isError ? (
        <ErrorState error={rules.error} retry={() => rules.refetch()} />
      ) : (
        <DataTable caption="Steuerregeln" columns={columns} rows={rules.data?.items ?? []} rowKey="id" loading={rules.isLoading} dense initialSort={{ key: "key", dir: "asc" }} />
      )}
      <p className="mt-2 text-xs text-faint">Werte als Dezimalzahl (0.25 = 25 %, Basiszins 0.0253 = 2,53 %). Voreinstellungen enthalten nur sicher veröffentlichte Werte.</p>
      <Dialog
        open={edit !== null}
        onClose={() => setEdit(null)}
        title={edit?.id ? "Regel ändern" : "Regel eintragen"}
        footer={
          <>
            <Button variant="ghost" onClick={() => setEdit(null)}>
              Abbrechen
            </Button>
            <Button
              loading={save.isPending}
              disabled={!edit?.key || !edit?.valid_from || !decInput(edit?.value ?? "")}
              onClick={() =>
                edit &&
                save.mutate(
                  [{ key: edit.key, valid_from: edit.valid_from, valid_to: edit.valid_to || null, value: decInput(edit.value ?? ""), source: edit.source || "Benutzereingabe", note: edit.note === "Voreinstellung" ? null : (edit.note ?? null) }],
                  { onSuccess: () => setEdit(null) },
                )
              }
            >
              Speichern
            </Button>
          </>
        }
      >
        {edit ? (
          <div className="grid gap-3">
            <Field label="Regel" htmlFor="rule-key">
              <Select id="rule-key" value={edit.key ?? ""} disabled={Boolean(edit.id)} onChange={(e) => setEdit({ ...edit, key: e.target.value })} options={Object.entries(RULE_LABEL).map(([value, label]) => ({ value, label }))} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Gültig ab" htmlFor="rule-from">
                <Input id="rule-from" type="date" value={edit.valid_from ?? ""} disabled={Boolean(edit.id)} onChange={(e) => setEdit({ ...edit, valid_from: e.target.value })} />
              </Field>
              <Field label="Gültig bis (optional)" htmlFor="rule-to">
                <Input id="rule-to" type="date" value={edit.valid_to ?? ""} onChange={(e) => setEdit({ ...edit, valid_to: e.target.value })} />
              </Field>
            </div>
            <Field label="Wert (Dezimalzahl)" htmlFor="rule-value" hint={edit.key === "basiszins" ? "z. B. 0,0253 für 2,53 %" : undefined}>
              <Input id="rule-value" inputMode="decimal" value={edit.value ?? ""} onChange={(e) => setEdit({ ...edit, value: e.target.value })} />
            </Field>
            <Field label="Quelle" htmlFor="rule-src">
              <Input id="rule-src" value={edit.source ?? ""} onChange={(e) => setEdit({ ...edit, source: e.target.value })} placeholder="z. B. BMF-Schreiben vom …" />
            </Field>
            {save.isError ? <p className="text-sm text-down">{errorMessage(save.error)}</p> : null}
          </div>
        ) : null}
      </Dialog>
    </Panel>
  );
}
