"use client";
/** Kalender (F-MACRO): Listen- und Wochenansicht, Filter nach Art/Land/Relevanz, Zeitzonenwahl, Verspätungen. */
import { useMemo, useState } from "react";

import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { InstrumentLink } from "@/components/ui/InstrumentLink";
import { PageHeader } from "@/components/ui/PageHeader";
import { Panel } from "@/components/ui/Panel";
import { Segmented } from "@/components/ui/Segmented";
import { Select } from "@/components/ui/Select";
import { Empty, ErrorState, Loading } from "@/components/ui/States";
import { useApi } from "@/lib/api";
import { DASH, fmtDate, fmtNumber } from "@/lib/format";
import { useSourcePrefs } from "@/lib/prefs";
import type { CalendarEvent, CalendarResponse } from "@/lib/types/macro";

import { addDays, localDateISO, TIMEZONES } from "./shared";

const KIND_OPTIONS: { value: string; label: string }[] = [
  { value: "earnings", label: "Quartalszahlen" },
  { value: "dividend", label: "Dividenden" },
  { value: "agm", label: "Hauptversammlungen" },
  { value: "central_bank", label: "Notenbanken" },
  { value: "inflation", label: "Inflation" },
  { value: "labor", label: "Arbeitsmarkt" },
  { value: "macro", label: "Weitere Makrodaten" },
  { value: "ipo", label: "Börsengänge" },
  { value: "split", label: "Aktiensplits" },
];

const SESSION: Record<string, string> = { bmo: "vor Börsenbeginn", amc: "nach Börsenschluss", dmh: "während der Handelszeit" };

function weekStart(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = Sonntag
  return addDays(iso, -((wd + 6) % 7));
}

export function EventBadges({ e }: { e: CalendarEvent }) {
  return (
    <span className="inline-flex flex-wrap gap-1">
      {e.late ? (
        <Badge tone="warning" title={e.late_reason ?? undefined}>
          verspätet
        </Badge>
      ) : null}
      {e.pending ? <Badge tone="warning">Ist-Wert ausstehend</Badge> : null}
      {e.provider === "manuell" ? <Badge tone="neutral">manuell gepflegt</Badge> : null}
      {e.relevance >= 3 ? <Badge tone="info">wichtig</Badge> : null}
    </span>
  );
}

function Numbers({ e }: { e: CalendarEvent }) {
  if (e.actual === null && e.consensus === null && e.previous === null) return null;
  const u = e.unit ? ` ${e.unit}` : "";
  return (
    <span className="num text-xs text-muted">
      Ist {e.actual === null ? DASH : fmtNumber(e.actual, 2) + u} · Konsens {e.consensus === null ? DASH : fmtNumber(e.consensus, 2) + u} · Vorher{" "}
      {e.previous === null ? DASH : fmtNumber(e.previous, 2) + u}
      {e.surprise !== null ? ` · Abweichung ${fmtNumber(e.surprise, 2)}` : ""}
    </span>
  );
}

function EventRow({ e, showSourceLink }: { e: CalendarEvent; showSourceLink: boolean }) {
  return (
    <li className="flex flex-col gap-1 border-b border-line py-2 last:border-b-0 sm:flex-row sm:items-start sm:gap-4">
      <span className="num w-28 shrink-0 text-sm text-muted">
        {e.local_time ?? (e.session ? SESSION[e.session] ?? "ohne Uhrzeit" : "ohne Uhrzeit")}
      </span>
      <span className="min-w-0 flex-1 space-y-0.5">
        <span className="flex flex-wrap items-center gap-2 text-sm">
          <Badge tone="neutral">{e.kind_label}</Badge>
          {e.instrument ? <InstrumentLink id={e.instrument.id} ticker={e.instrument.ticker} name={e.instrument.name} /> : null}
          <span>{e.title}</span>
          {e.country ? <span className="text-xs text-faint">{e.country}</span> : null}
        </span>
        <Numbers e={e} />
        {showSourceLink && e.source_url ? (
          <a href={e.source_url} target="_blank" rel="noopener noreferrer" className="block text-xs text-accent hover:underline">
            Quelle öffnen
          </a>
        ) : null}
      </span>
      <EventBadges e={e} />
    </li>
  );
}

export function CalendarView() {
  const today = localDateISO();
  const [view, setView] = useState<"liste" | "woche">("liste");
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(addDays(today, 14));
  const [kinds, setKinds] = useState<string[]>([]);
  const [country, setCountry] = useState("");
  const [rel, setRel] = useState<"1" | "2" | "3">("1");
  const [tz, setTz] = useState("Europe/Berlin");
  const { showSources } = useSourcePrefs();

  const wkStart = weekStart(from);
  const range = view === "woche" ? { from: wkStart, to: addDays(wkStart, 6) } : { from, to };
  const q = useApi<CalendarResponse>("/v1/calendar", {
    query: { from: range.from, to: range.to, kind: kinds.join(",") || undefined, country: country || undefined, tz, min_relevance: rel },
  });

  const byDay = useMemo(() => {
    const m = new Map<string, CalendarEvent[]>();
    for (const e of q.data?.items ?? []) {
      const arr = m.get(e.local_date) ?? [];
      arr.push(e);
      m.set(e.local_date, arr);
    }
    return m;
  }, [q.data]);

  const toggleKind = (k: string) => setKinds((cur) => (cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k]));

  return (
    <div className="space-y-4">
      <PageHeader
        title="Kalender"
        subtitle="Quartalszahlen, Dividenden, Hauptversammlungen, Notenbanken, Inflation, Arbeitsmarkt, Börsengänge und Splits. Konsens/Ist/Vorwert nur, wenn die Quelle sie liefert."
      />
      <Panel>
        <div className="flex flex-wrap items-end gap-3">
          <Segmented
            ariaLabel="Ansicht"
            value={view}
            onChange={setView}
            options={[
              { value: "liste", label: "Liste" },
              { value: "woche", label: "Woche" },
            ]}
          />
          <Field label={view === "woche" ? "Woche ab" : "Von"} htmlFor="kal-von">
            <Input id="kal-von" type="date" value={from} onChange={(e) => setFrom(e.target.value || today)} />
          </Field>
          {view === "liste" ? (
            <Field label="Bis" htmlFor="kal-bis">
              <Input id="kal-bis" type="date" value={to} onChange={(e) => setTo(e.target.value || addDays(from, 14))} />
            </Field>
          ) : (
            <span className="flex gap-1">
              <Button size="sm" variant="secondary" onClick={() => setFrom(addDays(wkStart, -7))} aria-label="Vorige Woche">
                ←
              </Button>
              <Button size="sm" variant="secondary" onClick={() => setFrom(addDays(wkStart, 7))} aria-label="Nächste Woche">
                →
              </Button>
            </span>
          )}
          <Field label="Zeitzone" htmlFor="kal-tz">
            <Select id="kal-tz" value={tz} onChange={(e) => setTz(e.target.value)} options={TIMEZONES.map((z) => ({ value: z, label: z }))} />
          </Field>
          <Field label="Land" htmlFor="kal-land">
            <Input id="kal-land" value={country} placeholder="z. B. US, DE" maxLength={8} onChange={(e) => setCountry(e.target.value.toUpperCase())} className="w-24" />
          </Field>
          <Segmented
            ariaLabel="Mindestrelevanz"
            value={rel}
            onChange={setRel}
            options={[
              { value: "1", label: "Alle" },
              { value: "2", label: "Relevant" },
              { value: "3", label: "Wichtig" },
            ]}
          />
        </div>
        <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Terminarten">
          {KIND_OPTIONS.map((k) => (
            <button
              key={k.value}
              type="button"
              aria-pressed={kinds.includes(k.value)}
              onClick={() => toggleKind(k.value)}
              className={`rounded-full border px-2.5 py-0.5 text-xs ${kinds.includes(k.value) ? "border-accent bg-accent-soft text-accent" : "border-line text-muted hover:text-fg"}`}
            >
              {k.label}
            </button>
          ))}
        </div>
        <p className="mt-2 text-xs text-faint">
          Zeiten in {tz}. „Wichtig“ = Werte aus Portfolio/Watchlist und zentrale Makrotermine. Notenbanktermine nur aus Quelle oder manuell mit Quellenangabe.
        </p>
      </Panel>
      {q.error ? <ErrorState error={q.error} retry={() => q.refetch()} /> : null}
      {q.isLoading ? <Loading rows={6} /> : null}
      {q.data && !q.data.items.length ? <Empty title="Keine Termine" hint="Im gewählten Zeitraum sind keine Termine bekannt." /> : null}
      {q.data && q.data.items.length && view === "liste" ? (
        <div className="space-y-3">
          {[...byDay.entries()].map(([day, evs]) => (
            <Panel key={day} title={fmtDate(day)}>
              <ul>
                {evs.map((e) => (
                  <EventRow key={e.id} e={e} showSourceLink={showSources} />
                ))}
              </ul>
            </Panel>
          ))}
        </div>
      ) : null}
      {q.data && view === "woche" ? (
        <div className="grid gap-2 md:grid-cols-7">
          {Array.from({ length: 7 }, (_, i) => addDays(wkStart, i)).map((day) => (
            <section key={day} className="min-h-24 rounded-md border border-line p-2" aria-label={fmtDate(day)}>
              <h3 className={`mb-1 text-xs font-semibold ${day === today ? "text-accent" : "text-muted"}`}>{fmtDate(day)}</h3>
              <ul className="space-y-1">
                {(byDay.get(day) ?? []).map((e) => (
                  <li key={e.id} className="text-xs">
                    <span className="num text-muted">{e.local_time ?? "–"}</span> {e.instrument?.ticker ? <strong>{e.instrument.ticker}</strong> : null} {e.title}
                    {e.late ? <span className="text-warn"> · verspätet</span> : null}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      ) : null}
    </div>
  );
}
