"use client";
/**
 * Unternehmensgraph (SVG): Kreis-Layout nach Ordnung (1./2./3. Grades). Bestätigte Kanten durchgezogen,
 * unbestätigte (z. B. aus Nachrichten erkannt) gestrichelt – sie sind Hypothesen, keine Fakten.
 */
import { Search, X } from "lucide-react";
import { useId, useMemo, useState } from "react";

import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { InstrumentLink } from "@/components/ui/InstrumentLink";
import { Panel } from "@/components/ui/Panel";
import { Segmented } from "@/components/ui/Segmented";
import { Select } from "@/components/ui/Select";
import { Empty, ErrorState, Loading } from "@/components/ui/States";
import { Toggle } from "@/components/ui/Toggle";
import { errorMessage, useApi, useApiMutation } from "@/lib/api";
import { cn } from "@/lib/cn";
import { useSourcePrefs } from "@/lib/prefs";
import { isAdmin, useSession } from "@/lib/session";
import type { SearchItem } from "@/lib/types/core";
import type { GraphEdgeView, GraphResponse } from "@/lib/types/news";

import { useClusters, useGraph } from "./hooks";

type Picked = { id: number; ticker: string; name?: string | null };

const RELATION_OPTIONS = [
  { value: "competitor", label: "Wettbewerber" },
  { value: "customer", label: "Kunde" },
  { value: "supplier", label: "Lieferant" },
  { value: "subsidiary", label: "Tochter" },
  { value: "partner", label: "Partner" },
  { value: "country", label: "Land" },
  { value: "commodity", label: "Rohstoff" },
];

const ORIGIN_LABEL: Record<string, string> = { anbieter: "Datenanbieter", manuell: "manuell", nachrichten: "aus Nachrichten" };

function InstrumentPicker({ value, onChange, label }: { value: Picked | null; onChange: (v: Picked | null) => void; label: string }) {
  const [q, setQ] = useState("");
  const listId = useId();
  const res = useApi<{ items: SearchItem[] } | SearchItem[]>(q.trim().length >= 1 && !value ? "/v1/search" : null, {
    query: { q: q.trim(), limit: 8 },
  });
  const items = Array.isArray(res.data) ? res.data : (res.data?.items ?? []);
  if (value) {
    return (
      <div className="flex h-9 items-center justify-between gap-2 rounded-md border border-line px-3 text-sm">
        <span className="min-w-0 truncate">
          <span className="font-medium">{value.ticker}</span>
          {value.name ? <span className="ml-2 text-muted">{value.name}</span> : null}
        </span>
        <button type="button" className="text-muted hover:text-fg" onClick={() => onChange(null)} aria-label="Auswahl entfernen">
          <X className="size-4" aria-hidden />
        </button>
      </div>
    );
  }
  return (
    <div className="relative">
      <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
      <Input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Ticker oder Name"
        aria-label={label}
        className="pl-8"
        role="combobox"
        aria-expanded={items.length > 0}
        aria-controls={listId}
        aria-autocomplete="list"
      />
      {q.trim() && (items.length > 0 || res.isFetched) ? (
        <ul id={listId} role="listbox" className="absolute z-20 mt-1 max-h-64 w-full overflow-auto rounded-md border border-line bg-bg py-1 shadow-lg">
          {items.length === 0 ? (
            <li className="px-3 py-2 text-xs text-muted">{res.isError ? "Suche derzeit nicht verfügbar" : "Keine Treffer"}</li>
          ) : (
            items.map((it) => (
              <li key={it.id} role="option" aria-selected={false}>
                <button
                  type="button"
                  className="flex w-full items-baseline gap-2 px-3 py-1.5 text-left text-sm hover:bg-surface-2"
                  onClick={() => {
                    onChange({ id: it.id, ticker: it.ticker, name: it.name });
                    setQ("");
                  }}
                >
                  <span className="font-medium">{it.ticker}</span>
                  <span className="truncate text-xs text-muted">{it.name}</span>
                </button>
              </li>
            ))
          )}
        </ul>
      ) : null}
    </div>
  );
}

type Pos = { x: number; y: number; label: string; sub?: string | null; order: number; external?: boolean };

function layout(g: GraphResponse, size: number): Map<string, Pos> {
  const c = size / 2;
  const radii = [0, size * 0.22, size * 0.36, size * 0.46];
  const pos = new Map<string, Pos>();
  const byOrder: Record<number, { key: string; label: string; sub?: string | null; external?: boolean }[]> = { 0: [], 1: [], 2: [], 3: [] };
  for (const n of g.nodes) {
    const o = n.order ?? 1;
    byOrder[Math.min(3, Math.max(0, o))].push({ key: `i${n.id}`, label: n.ticker ?? `#${n.id}`, sub: n.name });
  }
  for (const e of g.external_nodes) byOrder[1].push({ key: `x${e.label}`, label: e.label, external: true });
  for (const o of [0, 1, 2, 3]) {
    const list = byOrder[o].sort((a, b) => a.label.localeCompare(b.label));
    list.forEach((n, i) => {
      if (o === 0) {
        pos.set(n.key, { x: c, y: c, label: n.label, sub: n.sub, order: 0 });
        return;
      }
      const a = (2 * Math.PI * i) / Math.max(1, list.length) - Math.PI / 2 + o * 0.35;
      pos.set(n.key, { x: c + radii[o] * Math.cos(a), y: c + radii[o] * Math.sin(a), label: n.label, sub: n.sub, order: o, external: n.external });
    });
  }
  return pos;
}

function edgeKeys(e: GraphEdgeView): [string, string] {
  return [`i${e.src}`, e.dst !== null ? `i${e.dst}` : `x${e.dst_label}`];
}

function GraphSvg({ g, selected, onSelect }: { g: GraphResponse; selected: number | null; onSelect: (id: number | null) => void }) {
  const size = 560;
  const pos = useMemo(() => layout(g, size), [g]);
  return (
    <figure className="min-w-0">
      <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label="Unternehmensgraph" className="h-auto w-full max-w-[560px]">
        {[1, 2, 3].slice(0, g.depth).map((o) => (
          <circle key={o} cx={size / 2} cy={size / 2} r={[0, size * 0.22, size * 0.36, size * 0.46][o]} fill="none" className="stroke-line" strokeDasharray="1 4" />
        ))}
        {g.edges.map((e) => {
          const [a, b] = edgeKeys(e);
          const pa = pos.get(a);
          const pb = pos.get(b);
          if (!pa || !pb) return null;
          const active = selected === e.id;
          return (
            <g key={e.id} onClick={() => onSelect(active ? null : e.id)} className="cursor-pointer">
              <line
                x1={pa.x}
                y1={pa.y}
                x2={pb.x}
                y2={pb.y}
                strokeWidth={active ? 2.5 : 1.5}
                strokeDasharray={e.is_fact ? undefined : "5 4"}
                className={cn(e.is_fact ? "stroke-fg/60" : "stroke-warn", active && "stroke-accent")}
              >
                <title>
                  {`${e.relation_label} (${e.is_fact ? "bestätigt" : "unbestätigt"}, ${ORIGIN_LABEL[e.origin] ?? e.origin})`}
                </title>
              </line>
              <text x={(pa.x + pb.x) / 2} y={(pa.y + pb.y) / 2 - 3} textAnchor="middle" className="fill-muted text-[9px]">
                {e.relation_label}
              </text>
            </g>
          );
        })}
        {[...pos.entries()].map(([k, p]) => (
          <g key={k}>
            {p.external ? (
              <rect x={p.x - 30} y={p.y - 11} width={60} height={22} rx={4} className="fill-surface stroke-line" />
            ) : (
              <circle cx={p.x} cy={p.y} r={p.order === 0 ? 26 : 20} className={cn(p.order === 0 ? "fill-accent/15 stroke-accent" : "fill-surface stroke-line-strong")} />
            )}
            <text x={p.x} y={p.y + 3} textAnchor="middle" className="fill-fg text-[10px] font-medium">
              {p.label.length > 10 ? `${p.label.slice(0, 9)}…` : p.label}
            </text>
            {p.sub ? <title>{p.sub}</title> : null}
          </g>
        ))}
      </svg>
      <figcaption className="mt-2 flex flex-wrap items-center gap-4 text-xs text-muted" aria-label="Legende">
        <span className="inline-flex items-center gap-1.5">
          <svg width="28" height="6" aria-hidden>
            <line x1="0" y1="3" x2="28" y2="3" className="stroke-fg/60" strokeWidth="1.5" />
          </svg>
          bestätigt (Anbieter/manuell, mit Quelle)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <svg width="28" height="6" aria-hidden>
            <line x1="0" y1="3" x2="28" y2="3" className="stroke-warn" strokeWidth="1.5" strokeDasharray="5 4" />
          </svg>
          unbestätigt (z. B. aus Nachrichten) – Hypothese
        </span>
        <span className="inline-flex items-center gap-1.5">
          <svg width="14" height="14" aria-hidden>
            <rect x="1" y="3" width="12" height="8" rx="2" className="fill-surface stroke-line" />
          </svg>
          Land/Rohstoff
        </span>
      </figcaption>
    </figure>
  );
}

function EdgeRow({ e, g }: { e: GraphEdgeView; g: GraphResponse }) {
  const { showSources } = useSourcePrefs();
  const name = (id: number | null) => (id === null ? null : (g.nodes.find((n) => n.id === id)?.ticker ?? `#${id}`));
  return (
    <li className="flex flex-wrap items-center gap-x-2 gap-y-1 py-1.5 text-sm">
      <span className="font-medium">{name(e.src)}</span>
      {e.dst === null ? (
        <span className="text-muted">
          · {e.relation_label}: <span className="font-medium text-fg">{e.dst_label}</span>
        </span>
      ) : e.relation === "co_mention" ? (
        <span className="text-muted">
          gemeinsam genannt mit <span className="font-medium text-fg">{name(e.dst)}</span>
        </span>
      ) : (
        <span className="text-muted">
          ist {e.relation_label} von <span className="font-medium text-fg">{name(e.dst)}</span>
        </span>
      )}
      <Badge tone={e.is_fact ? "neutral" : "warning"}>{e.is_fact ? "bestätigt" : "unbestätigt"}</Badge>
      <span className="text-xs text-muted">{ORIGIN_LABEL[e.origin] ?? e.origin}</span>
      {e.uncertainty !== null ? <span className="num text-xs text-faint">Unsicherheit {Math.round(e.uncertainty * 100)} %</span> : null}
      {e.valid_to ? <span className="text-xs text-faint">gültig bis {e.valid_to}</span> : null}
      {showSources && e.source ? (
        <span className="text-xs text-muted">
          Quelle:{" "}
          {e.source_ref && /^https?:\/\//.test(e.source_ref) ? (
            <a href={e.source_ref} target="_blank" rel="noopener noreferrer nofollow" className="underline-offset-2 hover:underline">
              {e.source}
            </a>
          ) : (
            e.source
          )}
        </span>
      ) : null}
    </li>
  );
}

function AddEdgeForm({ src }: { src: Picked }) {
  const [dst, setDst] = useState<Picked | null>(null);
  const [label, setLabel] = useState("");
  const [relation, setRelation] = useState("supplier");
  const [source, setSource] = useState("");
  const [note, setNote] = useState("");
  const m = useApiMutation<Record<string, unknown>, GraphEdgeView>("POST", "/v1/graph/edges", { invalidate: ["/v1/graph"] });
  const external = relation === "country" || relation === "commodity";
  const can = source.trim().length >= 3 && (external ? label.trim().length > 0 : dst !== null);
  return (
    <form
      className="grid gap-2 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (!can) return;
        m.mutate(
          {
            src_instrument_id: src.id,
            dst_instrument_id: external ? null : dst?.id,
            dst_label: external ? label.trim() : null,
            relation,
            source: source.trim(),
            note: note.trim() || null,
          },
          {
            onSuccess: () => {
              setDst(null);
              setLabel("");
              setSource("");
              setNote("");
            },
          },
        );
      }}
    >
      <label className="text-xs text-muted">
        Beziehung
        <Select options={RELATION_OPTIONS} value={relation} onChange={(e) => setRelation(e.target.value)} />
      </label>
      <div className="text-xs text-muted">
        {external ? (
          <label>
            {relation === "country" ? "Land" : "Rohstoff"}
            <Input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={160} />
          </label>
        ) : (
          <>
            <span>Ziel-Unternehmen</span>
            <InstrumentPicker value={dst} onChange={setDst} label="Ziel-Unternehmen" />
          </>
        )}
      </div>
      <label className="text-xs text-muted">
        Beleg (Pflicht, z. B. Geschäftsbericht)
        <Input value={source} onChange={(e) => setSource(e.target.value)} maxLength={300} required />
      </label>
      <label className="text-xs text-muted">
        Notiz
        <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
      </label>
      <div className="flex items-center gap-3 sm:col-span-2">
        <Button type="submit" size="sm" variant="primary" disabled={!can} loading={m.isPending}>
          Beziehung speichern
        </Button>
        <span className="text-xs text-muted">
          {src.ticker} ist {RELATION_OPTIONS.find((r) => r.value === relation)?.label} von … – manuelle Einträge gelten als bestätigt.
        </span>
        {m.error ? <span className="text-xs text-down">{errorMessage(m.error)}</span> : null}
      </div>
    </form>
  );
}

export function CompanyGraph({ initialInstrument }: { initialInstrument?: Picked | null }) {
  const [inst, setInst] = useState<Picked | null>(initialInstrument ?? null);
  const [depth, setDepth] = useState<"1" | "2" | "3">("2");
  const [unconfirmed, setUnconfirmed] = useState(true);
  const [selected, setSelected] = useState<number | null>(null);
  const session = useSession();
  const g = useGraph(inst?.id ?? null, Number(depth), unconfirmed);
  const clusters = useClusters({ hours: 168, min_size: 1, limit: 30 });
  const suggestions = useMemo(() => {
    const m = new Map<number, Picked>();
    for (const c of clusters.data?.items ?? []) for (const i of c.instruments) if (!m.has(i.id)) m.set(i.id, { id: i.id, ticker: i.ticker, name: i.name });
    return [...m.values()].slice(0, 12);
  }, [clusters.data]);

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3 sm:grid-cols-[minmax(0,20rem)_auto_auto] sm:items-end">
        <div className="text-xs text-muted">
          <span>Unternehmen</span>
          <InstrumentPicker value={inst} onChange={(v) => { setInst(v); setSelected(null); }} label="Unternehmen wählen" />
        </div>
        <div className="flex items-center gap-2 text-xs text-muted">
          Tiefe
          <Segmented
            ariaLabel="Tiefe"
            value={depth}
            onChange={setDepth}
            options={[
              { value: "1", label: "1. Grad" },
              { value: "2", label: "2. Grad" },
              { value: "3", label: "3. Grad" },
            ]}
          />
        </div>
        <Toggle checked={unconfirmed} onChange={setUnconfirmed} label="Unbestätigte zeigen" />
      </div>
      {!inst ? (
        <div className="text-sm">
          <Empty title="Unternehmen wählen" hint="Der Graph zeigt Wettbewerber, Kunden, Lieferanten, Töchter, Partner sowie Länder- und Rohstoffbezüge." />
          {suggestions.length ? (
            <div className="flex flex-wrap gap-2">
              <span className="text-xs text-muted">Aktuell in den Nachrichten:</span>
              {suggestions.map((s) => (
                <button key={s.id} type="button" className="text-xs text-accent hover:underline" onClick={() => setInst(s)}>
                  {s.ticker}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      ) : g.isLoading ? (
        <Loading rows={6} />
      ) : g.error ? (
        <ErrorState error={g.error} retry={() => g.refetch()} />
      ) : g.data ? (
        <>
          <p className="text-xs text-warn">{g.data.disclaimer}</p>
          {g.data.edges.length === 0 ? (
            <Empty
              title="Keine Beziehungen erfasst"
              hint="Beziehungen stammen aus Anbieterdaten (z. B. Wettbewerber), manuellen Einträgen mit Beleg oder – unbestätigt – aus Nachrichten."
            />
          ) : (
            <div className="grid gap-6 xl:grid-cols-[minmax(0,560px)_minmax(0,1fr)]">
              <GraphSvg g={g.data} selected={selected} onSelect={setSelected} />
              <div className="flex min-w-0 flex-col gap-4">
                <Panel title={`Belegte Beziehungen (${g.data.facts.length})`}>
                  <ul className="divide-y divide-line">
                    {g.data.facts.map((e) => (
                      <EdgeRow key={e.id} e={e} g={g.data} />
                    ))}
                  </ul>
                </Panel>
                {unconfirmed ? (
                  <Panel title={`Unbestätigte Hinweise (${g.data.unconfirmed.length})`}>
                    <p className="mb-1 text-xs text-faint">Nicht als Tatsache behandeln – aus Nachrichten oder gemeinsamen Nennungen abgeleitet.</p>
                    <ul className="divide-y divide-line">
                      {g.data.unconfirmed.map((e) => (
                        <EdgeRow key={e.id} e={e} g={g.data} />
                      ))}
                    </ul>
                  </Panel>
                ) : null}
              </div>
            </div>
          )}
          <Panel title="Mögliche Folgeeffekte">
            <div className="grid gap-4 md:grid-cols-3">
              {(["1", "2", "3"] as const).slice(0, Number(depth)).map((o) => (
                <div key={o}>
                  <h3 className="mb-1 text-xs font-medium text-muted">{o}. Ordnung</h3>
                  {g.data.effects[o].length ? (
                    <ul className="space-y-1 text-sm">
                      {g.data.effects[o].map((e) => (
                        <li key={e.instrument_id} className="flex items-center justify-between gap-2">
                          {e.ticker ? <InstrumentLink id={e.instrument_id} ticker={e.ticker} name={null} /> : <span>#{e.instrument_id}</span>}
                          <span className="flex items-center gap-2 text-xs">
                            <span className={e.confirmed_path ? "text-muted" : "text-warn"}>{e.confirmed_path ? "belegt" : "Hypothese"}</span>
                            <span className="num text-faint" title="Produkt der Sicherheiten entlang des Pfads">
                              {Math.round(e.strength * 100)} %
                            </span>
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-xs text-faint">keine</p>
                  )}
                </div>
              ))}
            </div>
            <p className="mt-2 text-xs text-faint">
              Stärke = Sicherheit der Beziehungskette, keine Wirkungsgröße. Korrelation ist keine Kausalität.
            </p>
          </Panel>
          {isAdmin(session) && inst ? (
            <Panel title="Beziehung manuell erfassen">
              <AddEdgeForm src={inst} />
            </Panel>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
