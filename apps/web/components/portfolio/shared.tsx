"use client";
/** Gemeinsame Bausteine des Portfolio-Bereichs (F-PORTFOLIO). */
import { Search, X } from "lucide-react";
import { useId, useState, type ReactNode } from "react";

import { Button, Dialog, Field, Input, Select } from "@/components/ui";
import { errorMessage, useApi, useApiMutation } from "@/lib/api";
import { cn } from "@/lib/cn";
import { fmtMoney } from "@/lib/format";
import type { SearchItem } from "@/lib/types/core";
import type { PortfolioBase, PortfolioListItem } from "@/lib/types/portfolio";

/** Query-Präfixe, die nach Änderungen neu geladen werden. */
export const PF_INVALIDATE = ["/v1/portfolio", "/v1/risk"];

/** Dezimal-String → Zahl (nur für Diagramme/Vorzeichen; Anzeige von Geld über fmtMoney mit String). */
export function num(v: string | number | null | undefined): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

/** Geldbetrag mit Vorzeichenfarbe. */
export function MoneyTone({ value, currency = "EUR", signed = true }: { value: string | number | null | undefined; currency?: string; signed?: boolean }) {
  const n = num(value);
  const tone = n === null || n === 0 ? "text-fg" : n > 0 ? "text-up" : "text-down";
  const text = fmtMoney(value ?? null, currency);
  return <span className={cn("num", tone)}>{signed && n !== null && n > 0 ? "+" + text : text}</span>;
}

export function usePortfolios() {
  return useApi<{ items: PortfolioListItem[]; total: number }>("/v1/portfolio");
}

/** Instrumentsuche (Ticker, Name, ISIN) über /v1/search. */
export function InstrumentSearch({
  value,
  onChange,
  placeholder = "Ticker, Name oder ISIN",
  id,
}: {
  value: { id: number; ticker: string; name?: string | null; currency?: string | null } | null;
  onChange: (v: { id: number; ticker: string; name?: string | null; currency?: string | null } | null) => void;
  placeholder?: string;
  id?: string;
}) {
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
        <button type="button" className="rounded-sm text-muted hover:text-fg" onClick={() => onChange(null)} aria-label="Instrument entfernen">
          <X className="size-4" aria-hidden />
        </button>
      </div>
    );
  }
  return (
    <div className="relative">
      <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
      <Input
        id={id}
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder={placeholder}
        className="pl-8"
        role="combobox"
        aria-expanded={items.length > 0}
        aria-controls={listId}
        aria-autocomplete="list"
      />
      {q.trim() && (items.length > 0 || res.isFetched) ? (
        <ul id={listId} role="listbox" className="absolute z-30 mt-1 max-h-64 w-full overflow-auto rounded-md border border-line bg-bg py-1 shadow-lg">
          {items.length === 0 ? (
            <li className="px-3 py-2 text-xs text-muted">{res.isError ? "Suche derzeit nicht verfügbar" : "Keine Treffer"}</li>
          ) : (
            items.map((it) => (
              <li key={it.id} role="option" aria-selected={false}>
                <button
                  type="button"
                  className="flex w-full items-baseline gap-2 px-3 py-1.5 text-left text-sm hover:bg-surface-2"
                  onClick={() => {
                    onChange({ id: it.id, ticker: it.ticker, name: it.name, currency: it.currency ?? null });
                    setQ("");
                  }}
                >
                  <span className="font-medium">{it.ticker}</span>
                  <span className="min-w-0 truncate text-muted">{it.name}</span>
                  {it.isin ? <span className="ml-auto shrink-0 text-xs text-faint">{it.isin}</span> : null}
                </button>
              </li>
            ))
          )}
        </ul>
      ) : null}
    </div>
  );
}

/** Dialog zum Anlegen eines Depots (echt oder Papierdepot). */
export function CreatePortfolioDialog({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated?: (p: PortfolioBase) => void }) {
  const [name, setName] = useState("");
  const [kind, setKind] = useState<"real" | "paper">("real");
  const [ccy, setCcy] = useState("EUR");
  const [bench, setBench] = useState<{ id: number; ticker: string; name?: string | null } | null>(null);
  const create = useApiMutation<object, PortfolioBase>("POST", "/v1/portfolio", { invalidate: PF_INVALIDATE });
  const submit = () =>
    create.mutate(
      { name: name.trim(), kind, base_currency: ccy, benchmark_instrument_id: bench?.id ?? null },
      {
        onSuccess: (p) => {
          setName("");
          onCreated?.(p);
          onClose();
        },
      },
    );
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Depot anlegen"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Abbrechen
          </Button>
          <Button onClick={submit} loading={create.isPending} disabled={!name.trim()}>
            Anlegen
          </Button>
        </>
      }
    >
      <div className="grid gap-3">
        <Field label="Name" htmlFor="pf-name" required>
          <Input id="pf-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={128} autoFocus />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Art" htmlFor="pf-kind">
            <Select
              id="pf-kind"
              value={kind}
              onChange={(e) => setKind(e.target.value as "real" | "paper")}
              options={[
                { value: "real", label: "Echtes Depot" },
                { value: "paper", label: "Papierdepot (Simulation)" },
              ]}
            />
          </Field>
          <Field label="Basiswährung" htmlFor="pf-ccy">
            <Select id="pf-ccy" value={ccy} onChange={(e) => setCcy(e.target.value)} options={["EUR", "USD", "CHF", "GBP"].map((c) => ({ value: c, label: c }))} />
          </Field>
        </div>
        <Field label="Benchmark (optional)" hint="Vergleich der zeitgewichteten Rendite, z. B. ein MSCI-World-ETF">
          <InstrumentSearch value={bench} onChange={setBench} />
        </Field>
        {create.isError ? <p className="text-sm text-down">{errorMessage(create.error)}</p> : null}
      </div>
    </Dialog>
  );
}

/** Kleine Beschriftungszeile mit Wert (für dichte Kennzahlenlisten). */
export function Row({ label, children, hint }: { label: ReactNode; children: ReactNode; hint?: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1 text-sm">
      <span className="text-muted">
        {label}
        {hint ? <span className="ml-1 text-xs text-faint">{hint}</span> : null}
      </span>
      <span className="num text-right">{children}</span>
    </div>
  );
}

/** Warnliste (z. B. fehlende Kurse); zeigt nichts, wenn leer. */
export function Warnings({ items, className }: { items?: string[] | null; className?: string }) {
  if (!items || items.length === 0) return null;
  return (
    <ul className={cn("space-y-1 rounded-md border border-warn/40 bg-warn-soft px-3 py-2 text-xs text-warn", className)}>
      {items.map((w) => (
        <li key={w}>{w}</li>
      ))}
    </ul>
  );
}

/** Lokales Datum/Zeit für <input type="datetime-local"> (ohne Sekunden). */
export function nowLocalInput(): string {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
}

/** Wert aus <input type="datetime-local"> → ISO in UTC. */
export function localInputToIso(v: string): string {
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? v : d.toISOString();
}

/** Deutsche Dezimaleingabe ("1.234,56") → API-String ("1234.56"); leer → null. */
export function decInput(v: string): string | null {
  const s = v.trim().replace(/\s/g, "");
  if (!s) return null;
  if (s.includes(",")) return s.replace(/\./g, "").replace(",", ".");
  return s;
}
