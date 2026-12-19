"use client";
/** Screener: Filterbaukasten, natürliche Sprache mit Vorschau + Bestätigung, Ergebnistabelle, gespeicherte Screens, CSV. */
import { Download, Plus, Sparkles, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";

import { Badge, Button, DataTable, Empty, ErrorState, Field, Input, InstrumentLink, Loading, PageHeader, Panel, Select, SignInToSave, Toggle, useCanSave, type Column } from "@/components/ui";
import { api, ApiError, buildUrl, errorMessage, useApi, useApiMutation } from "@/lib/api";
import { fmtCompact, fmtNumber, fmtPct } from "@/lib/format";
import { useViewer } from "@/lib/session";
import type { Paged, SavedScreen, ScreenerDefinition, ScreenerField, ScreenerFieldsResponse, ScreenerFilter, ScreenerParse, ScreenerRow, ScreenerRunResponse } from "@/lib/types/strategy";

const OP_LABEL: Record<string, string> = { "<": "<", "<=": "≤", ">": ">", ">=": "≥", "=": "=", "!=": "≠", between: "zwischen", in: "in", contains: "enthält" };
const EMPTY: ScreenerDefinition = { universe: { membership: null, asset_class: null }, filters: [], sort: null, columns: [] };

function fmtValue(f: ScreenerField | undefined, v: ScreenerRow["values"][string]): string {
  if (v === null || v === undefined) return "–";
  if (Array.isArray(v)) return v.join(", ");
  if (typeof v === "string") return v;
  if (!f) return fmtNumber(v, 2);
  if (f.unit === "pct") return fmtPct(v, 2, f.key.includes("change") || f.key.includes("momentum") || f.key.includes("dist") || f.key.includes("growth") || f.key.includes("drawdown"));
  if (f.unit === "EUR") return `${fmtCompact(v)} €`;
  if (f.unit === "score") return fmtNumber(v, 0);
  return fmtNumber(v, 2);
}

function FilterRow({ f, fields, onChange, onRemove }: { f: ScreenerFilter; fields: ScreenerField[]; onChange: (f: ScreenerFilter) => void; onRemove: () => void }) {
  const fld = fields.find((x) => x.key === f.field);
  const isBetween = f.op === "between";
  const arr = Array.isArray(f.value) ? f.value : [f.value, f.value];
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Select aria-label="Feld" className="w-56" value={f.field} options={fields.filter((x) => x.key !== "name").map((x) => ({ value: x.key, label: `${x.label}${x.unit === "pct" ? " (%)" : x.unit === "EUR" ? " (€)" : ""}` }))} onChange={(e) => {
        const nf = fields.find((x) => x.key === e.target.value)!;
        onChange({ field: nf.key, op: nf.ops[0], value: nf.type === "number" ? 0 : nf.options[0] ?? "" });
      }} />
      <Select aria-label="Operator" className="w-28" value={f.op} options={(fld?.ops ?? []).map((o) => ({ value: o, label: OP_LABEL[o] ?? o }))} onChange={(e) => onChange({ ...f, op: e.target.value, value: e.target.value === "between" ? [Number(arr[0]) || 0, Number(arr[1]) || 0] : e.target.value === "in" ? [String(arr[0])] : Array.isArray(f.value) ? f.value[0] : f.value })} />
      {fld?.type === "number" ? (
        isBetween ? (
          <>
            <Input aria-label="von" className="w-24" inputMode="decimal" defaultValue={String(arr[0])} onBlur={(e) => onChange({ ...f, value: [Number(e.target.value.replace(",", ".")), Number(arr[1])] })} />
            <span className="text-xs text-muted">und</span>
            <Input aria-label="bis" className="w-24" inputMode="decimal" defaultValue={String(arr[1])} onBlur={(e) => onChange({ ...f, value: [Number(arr[0]), Number(e.target.value.replace(",", "."))] })} />
          </>
        ) : (
          <Input aria-label="Wert" className="w-32" inputMode="decimal" defaultValue={String(f.value)} onBlur={(e) => onChange({ ...f, value: Number(e.target.value.replace(",", ".")) })} />
        )
      ) : fld?.options.length ? (
        <Select aria-label="Wert" className="w-48" value={String(Array.isArray(f.value) ? f.value[0] : f.value)} options={fld.options.map((o) => ({ value: o, label: o }))} onChange={(e) => onChange({ ...f, value: f.op === "in" ? [e.target.value] : e.target.value })} />
      ) : (
        <Input aria-label="Wert" className="w-40" defaultValue={String(f.value)} onBlur={(e) => onChange({ ...f, value: e.target.value })} />
      )}
      {fld?.unit && <span className="text-xs text-muted">{fld.unit === "pct" ? "%" : fld.unit === "EUR" ? "€ (z. B. 10000000000 = 10 Mrd.)" : fld.unit}</span>}
      <Button variant="ghost" size="sm" aria-label="Filter entfernen" onClick={onRemove}><Trash2 className="size-4" aria-hidden /></Button>
    </div>
  );
}

export function ScreenerView() {
  const meta = useApi<ScreenerFieldsResponse>("/v1/screener/fields");
  const viewer = useViewer();
  const owner = viewer === "owner";
  const { canSave } = useCanSave();
  const saved = useApi<Paged<SavedScreen>>("/v1/screener/saved", { query: { limit: 100 }, enabled: canSave });
  const [defn, setDefn] = useState<ScreenerDefinition>(EMPTY);
  const [applied, setApplied] = useState<ScreenerDefinition | null>(null);
  const [cursors, setCursors] = useState<(string | null)[]>([null]);
  const [nlText, setNlText] = useState("");
  const [useAi, setUseAi] = useState(false);
  const [preview, setPreview] = useState<ScreenerParse | null>(null);
  const [parsing, setParsing] = useState(false);
  const [saveName, setSaveName] = useState("");
  const [err, setErr] = useState<string[] | null>(null);
  const fields = useMemo(() => meta.data?.fields ?? [], [meta.data]);
  const byKey = useMemo(() => Object.fromEntries(fields.map((f) => [f.key, f])), [fields]);

  const [res, setRes] = useState<ScreenerRunResponse | null>(null);
  const [running, setRunning] = useState(false);

  async function run(d: ScreenerDefinition, cur: string | null = null) {
    setRunning(true);
    setErr(null);
    try {
      const r = await api<ScreenerRunResponse>("/v1/screener/run", { method: "POST", body: { definition: d }, query: { cursor: cur, limit: 50 } });
      setRes(r);
      setApplied(d);
    } catch (e) {
      const p = e instanceof ApiError ? (e.details as { problems?: string[] } | undefined)?.problems : undefined;
      setErr(p?.length ? p : [errorMessage(e)]);
    } finally {
      setRunning(false);
    }
  }

  async function parse() {
    setParsing(true);
    setPreview(null);
    try {
      setPreview(await api<ScreenerParse>("/v1/screener/parse", { method: "POST", body: { query: nlText, use_ai: useAi } }));
    } catch (e) {
      setErr([errorMessage(e)]);
    } finally {
      setParsing(false);
    }
  }

  const saveM = useApiMutation<{ name: string; definition: ScreenerDefinition; nl_query?: string }, SavedScreen>("POST", "/v1/screener/saved", { invalidate: ["/v1/screener/saved"] });
  const delM = useApiMutation<number, void>("DELETE", (id) => `/v1/screener/saved/${id}`, { invalidate: ["/v1/screener/saved"] });

  if (meta.isLoading) return <Loading rows={8} />;
  if (meta.error) return <ErrorState error={meta.error} retry={() => meta.refetch()} />;

  const columns: Column<ScreenerRow>[] = [
    { key: "ticker", header: "Titel", cell: (r) => <InstrumentLink id={r.instrument_id} ticker={r.ticker} name={r.name} />, sortValue: (r) => r.ticker },
    ...(res?.columns ?? meta.data!.default_columns).concat((applied?.filters ?? []).map((f) => f.field).filter((k) => k !== "name"))
      .filter((k, i, a) => a.indexOf(k) === i && byKey[k])
      .map<Column<ScreenerRow>>((k) => ({
        key: k,
        header: byKey[k].label,
        align: byKey[k].type === "number" ? "right" : "left",
        cell: (r) => <span title={r.notes[k]} className={r.notes[k] ? "text-faint" : ""}>{fmtValue(byKey[k], r.values[k])}</span>,
        sortValue: (r) => {
          const v = r.values[k];
          return typeof v === "number" || typeof v === "string" ? v : null;
        },
      })),
    { key: "fresh", header: "Kurs", cell: (r) => <span className="text-xs text-muted">{r.freshness.label ?? r.freshness.status}</span>, hideBelow: "md" },
  ];
  const exportHref = applied ? buildUrl("/v1/screener/export", { definition: JSON.stringify(applied) }) : null;

  return (
    <div className="space-y-4">
      <PageHeader title="Screener" subtitle="Filtern Sie Aktien, ETFs und Krypto nach Kurs-, Score-, Technik- und Fundamentaldaten." />
      <Panel title="In natürlicher Sprache" actions={owner ? <Toggle checked={useAi} onChange={setUseAi} label="KI-Vorschlag" description="nur wenn konfiguriert" /> : null}>
        <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); if (nlText.trim()) parse(); }}>
          <Input className="min-w-64 flex-1" value={nlText} maxLength={500} onChange={(e) => setNlText(e.target.value)} placeholder="z. B. DAX-Werte mit RSI unter 30 und Dividendenrendite über 3 %" aria-label="Suchanfrage" />
          <Button type="submit" loading={parsing} disabled={!nlText.trim()}><Sparkles className="size-4" aria-hidden />Interpretieren</Button>
        </form>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {meta.data!.examples.map((ex) => <button key={ex} type="button" className="rounded border border-line px-2 py-0.5 text-xs text-muted hover:text-fg" onClick={() => setNlText(ex)}>{ex}</button>)}
        </div>
        {preview && (
          <div className="mt-3 space-y-2 rounded-md border border-line p-3 text-sm" role="status">
            <div className="flex items-center gap-2">
              <span className="font-medium">Vorschau – so wurde die Anfrage verstanden</span>
              <Badge tone={preview.source === "ki" ? "warning" : "info"}>{preview.source === "ki" ? "KI-Vorschlag" : "regelbasiert"}</Badge>
              {!preview.valid && <Badge tone="negative">unvollständig</Badge>}
            </div>
            {preview.description.length ? <ul className="list-inside list-disc">{preview.description.map((d) => <li key={d}>{d}</li>)}</ul> : <p className="text-muted">Keine Bedingung erkannt.</p>}
            {preview.unrecognized.length > 0 && <p className="text-down">Nicht erkannt (nicht übernommen): {preview.unrecognized.join(" · ")}</p>}
            {[...preview.warnings, ...preview.problems].map((w) => <p key={w} className="text-warn">{w}</p>)}
            <div className="flex gap-2">
              <Button size="sm" disabled={!preview.definition.filters.length && !preview.definition.universe.membership && !preview.definition.universe.asset_class} onClick={() => {
                const d = { ...preview.definition, columns: preview.definition.columns.length ? preview.definition.columns : meta.data!.default_columns };
                setDefn(d);
                setPreview(null);
                setCursors([null]);
                run(d);
              }}>Bestätigen & ausführen</Button>
              <Button size="sm" variant="secondary" onClick={() => { setDefn({ ...preview.definition }); setPreview(null); }}>Nur in Filter übernehmen</Button>
              <Button size="sm" variant="ghost" onClick={() => setPreview(null)}>Verwerfen</Button>
            </div>
          </div>
        )}
      </Panel>

      <div className="grid gap-4 lg:grid-cols-[1fr_16rem]">
        <Panel
          title="Filter"
          actions={<Button size="sm" loading={running} onClick={() => { setCursors([null]); run(defn); }}>Ausführen</Button>}
        >
          <div className="mb-3 grid gap-3 sm:grid-cols-3">
            <Field label="Index"><Select value={defn.universe.membership ?? ""} options={[{ value: "", label: "– alle –" }, ...meta.data!.memberships.map((m) => ({ value: m, label: m }))]} onChange={(e) => setDefn({ ...defn, universe: { ...defn.universe, membership: e.target.value || null } })} /></Field>
            <Field label="Anlageklasse"><Select value={defn.universe.asset_class ?? ""} options={[{ value: "", label: "– alle –" }, ...meta.data!.asset_classes.map((m) => ({ value: m, label: m }))]} onChange={(e) => setDefn({ ...defn, universe: { ...defn.universe, asset_class: e.target.value || null } })} /></Field>
            <Field label="Sortierung">
              <div className="flex gap-1">
                <Select value={defn.sort?.field ?? ""} options={[{ value: "", label: owner ? "Gesamtscore" : "Standard" }, ...fields.filter((f) => f.type === "number").map((f) => ({ value: f.key, label: f.label }))]} onChange={(e) => setDefn({ ...defn, sort: e.target.value ? { field: e.target.value, dir: defn.sort?.dir ?? "desc" } : null })} />
                <Select className="w-24" value={defn.sort?.dir ?? "desc"} options={[{ value: "desc", label: "absteigend" }, { value: "asc", label: "aufsteigend" }]} onChange={(e) => {
                  const field = defn.sort?.field ?? (owner ? "score_total" : null);
                  setDefn({ ...defn, sort: field ? { field, dir: e.target.value as "asc" | "desc" } : null });
                }} />
              </div>
            </Field>
          </div>
          <div className="space-y-2">
            {defn.filters.map((f, i) => (
              <FilterRow key={`${i}-${f.field}`} f={f} fields={fields} onChange={(nf) => setDefn({ ...defn, filters: defn.filters.map((x, j) => (j === i ? nf : x)) })} onRemove={() => setDefn({ ...defn, filters: defn.filters.filter((_, j) => j !== i) })} />
            ))}
            <Button variant="secondary" size="sm" disabled={defn.filters.length >= 20} onClick={() => setDefn({ ...defn, filters: [...defn.filters, { field: "pe", op: "<", value: 15 }] })}><Plus className="size-4" aria-hidden /> Filter</Button>
          </div>
          {err && <ul className="mt-3 space-y-1 text-sm text-down" role="alert">{err.map((e) => <li key={e}>{e}</li>)}</ul>}
          <ul className="mt-3 space-y-0.5 text-xs text-faint">{meta.data!.notes.map((n) => <li key={n}>{n}</li>)}</ul>
        </Panel>
        <Panel title="Gespeicherte Screens">
          {!canSave ? <SignInToSave /> : null}
          <ul className="space-y-1 text-sm" hidden={!canSave}>
            {saved.data?.items.map((s) => (
              <li key={s.id} className="flex items-center justify-between gap-1">
                <button type="button" className="truncate text-left hover:underline" title={s.description.join(" · ")} onClick={() => { setDefn(s.definition); setCursors([null]); run(s.definition); }}>{s.name}</button>
                <Button variant="ghost" size="sm" aria-label={`${s.name} löschen`} onClick={() => delM.mutate(s.id)}><Trash2 className="size-3.5" aria-hidden /></Button>
              </li>
            ))}
            {!saved.data?.items.length && <li className="text-muted">Noch keine.</li>}
          </ul>
          <div className="mt-3 flex gap-1" hidden={!canSave}>
            <Input value={saveName} onChange={(e) => setSaveName(e.target.value)} placeholder="Name" aria-label="Name des Screens" maxLength={128} />
            <Button size="sm" variant="secondary" disabled={!saveName.trim()} loading={saveM.isPending} onClick={async () => {
              try {
                await saveM.mutateAsync({ name: saveName.trim(), definition: defn, nl_query: nlText || undefined });
                setSaveName("");
              } catch (e) {
                setErr([errorMessage(e)]);
              }
            }}>Speichern</Button>
          </div>
        </Panel>
      </div>

      {res ? (
        <Panel
          title={`Ergebnis: ${res.matched} von ${res.universe_size} Titeln`}
          actions={exportHref ? <a href={exportHref} className="inline-flex items-center gap-1 text-sm text-muted hover:text-fg" download><Download className="size-4" aria-hidden />CSV</a> : null}
        >
          {res.description.length > 0 && <p className="mb-2 text-xs text-muted">{res.description.join(" · ")}</p>}
          {res.warnings.map((w) => <p key={w} className="mb-1 text-xs text-warn">{w}</p>)}
          <DataTable caption="Screener-Ergebnis" columns={columns} rows={res.items} rowKey="instrument_id" dense loading={running} empty="Keine Treffer für diese Filter." />
          <div className="mt-2 flex items-center justify-between text-sm">
            <Button size="sm" variant="ghost" disabled={cursors.length <= 1} onClick={() => { const c = cursors.slice(0, -1); setCursors(c); run(applied!, c[c.length - 1]); }}>Zurück</Button>
            <span className="text-xs text-muted">Seite {cursors.length}</span>
            <Button size="sm" variant="ghost" disabled={!res.next_cursor} onClick={() => { setCursors([...cursors, res.next_cursor]); run(applied!, res.next_cursor); }}>Weiter</Button>
          </div>
        </Panel>
      ) : (
        <Empty title="Noch keine Abfrage" hint="Filter zusammenstellen oder eine Anfrage in natürlicher Sprache interpretieren lassen." />
      )}
    </div>
  );
}
