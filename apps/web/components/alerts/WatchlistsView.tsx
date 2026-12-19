"use client";
/** /watchlists – mehrere Listen, Live-Kurse, Notizen, Kursziele, Benachrichtigungen je Liste, Alarme je Wert. */
import { Bell, Plus, Settings2, Trash2 } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/Button";
import { Change } from "@/components/ui/Change";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { Dialog } from "@/components/ui/Dialog";
import { Field } from "@/components/ui/Field";
import { FreshnessBadge } from "@/components/ui/FreshnessBadge";
import { Input } from "@/components/ui/Input";
import { InstrumentLink } from "@/components/ui/InstrumentLink";
import { PageHeader } from "@/components/ui/PageHeader";
import { Panel } from "@/components/ui/Panel";
import { ScoreBadge } from "@/components/ui/ScoreBadge";
import { Select } from "@/components/ui/Select";
import { Empty, ErrorState, Loading } from "@/components/ui/States";
import { Tabs } from "@/components/ui/Tabs";
import { Textarea } from "@/components/ui/Textarea";
import { Toggle } from "@/components/ui/Toggle";
import { errorMessage, useApi, useApiMutation } from "@/lib/api";
import { fmtDate, fmtPrice } from "@/lib/format";
import { useLiveQuotes } from "@/lib/stream";
import type { AlertPriority, Channel, WatchlistDetail, WatchlistItemView, WatchlistOptions, WatchlistSummary } from "@/lib/types/alerts";
import type { QuoteView } from "@/lib/types/core";

import { RuleForm } from "./RuleForm";
import { ChannelPicker, InstrumentSearch, numInput, parseNum, PRIORITIES, PRIORITY_LABEL, ruleSummary } from "./shared";

const INVALIDATE = ["/v1/watchlists", "/v1/alerts"];

export function WatchlistsView() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const lists = useApi<{ items: WatchlistSummary[] }>("/v1/watchlists");
  const [createOpen, setCreateOpen] = useState(false);
  const urlId = Number(params.get("id")) || null;
  const items = lists.data?.items ?? [];
  const selected = items.find((w) => w.id === urlId)?.id ?? items[0]?.id ?? null;
  const select = (id: number) => router.replace(`${pathname}?id=${id}`, { scroll: false });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Watchlists"
        subtitle="Beobachtete Werte mit Live-Kursen, Kurszielen, Notizen und Benachrichtigungen."
        actions={
          <Button size="sm" onClick={() => setCreateOpen(true)}>
            <Plus className="size-4" aria-hidden /> Neue Watchlist
          </Button>
        }
      />
      {lists.isLoading ? (
        <Loading rows={6} />
      ) : lists.isError ? (
        <ErrorState error={lists.error} retry={() => void lists.refetch()} />
      ) : !items.length ? (
        <Empty
          title="Noch keine Watchlist"
          hint="Legen Sie eine Liste an und fügen Sie Werte hinzu – mit Kursziel werden Sie beim Erreichen benachrichtigt."
          action={
            <Button size="sm" onClick={() => setCreateOpen(true)}>
              Watchlist anlegen
            </Button>
          }
        />
      ) : (
        <>
          <Tabs
            ariaLabel="Watchlists"
            value={String(selected)}
            onChange={(id) => select(Number(id))}
            tabs={items.map((w) => ({ id: String(w.id), label: w.name, badge: <span className="num">{w.item_count}</span> }))}
          />
          {selected !== null ? <WatchlistPanel key={selected} id={selected} onDeleted={() => router.replace(pathname)} /> : null}
        </>
      )}
      <Dialog open={createOpen} onClose={() => setCreateOpen(false)} title="Neue Watchlist" size="lg">
        {createOpen ? (
          <OptionsForm
            onDone={(wl) => {
              setCreateOpen(false);
              select(wl.id);
            }}
            onCancel={() => setCreateOpen(false)}
          />
        ) : null}
      </Dialog>
    </div>
  );
}

// --------------------------------------------------------------------------- Liste
function WatchlistPanel({ id, onDeleted }: { id: number; onDeleted: () => void }) {
  const q = useApi<WatchlistDetail>(`/v1/watchlists/${id}`, { refetchInterval: 120_000 });
  const ids = useMemo(() => (q.data?.items ?? []).map((i) => i.instrument_id), [q.data]);
  const live = useLiveQuotes(ids);
  const [addOpen, setAddOpen] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [editItem, setEditItem] = useState<WatchlistItemView | null>(null);
  const [alarmFor, setAlarmFor] = useState<WatchlistItemView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const del = useApiMutation<null>("DELETE", `/v1/watchlists/${id}`, { invalidate: INVALIDATE });
  const remove = useApiMutation<{ itemId: number }>("DELETE", (b) => `/v1/watchlists/${id}/items/${b.itemId}`, { invalidate: INVALIDATE });

  if (q.isLoading) return <Loading rows={6} />;
  if (q.isError || !q.data) return <ErrorState error={q.error} retry={() => void q.refetch()} />;
  const wl = q.data;
  const quoteOf = (it: WatchlistItemView): QuoteView | null => live[it.instrument_id] ?? it.quote;

  const columns: Column<WatchlistItemView>[] = [
    {
      key: "wert",
      header: "Wert",
      cell: (it) => {
        const qv = quoteOf(it);
        return <InstrumentLink id={it.instrument_id} ticker={qv?.ticker ?? `#${it.instrument_id}`} name={qv?.name} />;
      },
      sortValue: (it) => quoteOf(it)?.ticker ?? "",
    },
    {
      key: "kurs",
      header: "Kurs",
      align: "right",
      cell: (it) => {
        const qv = quoteOf(it);
        return (
          <div className="flex flex-col items-end gap-0.5">
            <span className="num">{fmtPrice(qv?.price, qv?.currency)}</span>
            <FreshnessBadge freshness={qv?.freshness} compact />
          </div>
        );
      },
      sortValue: (it) => quoteOf(it)?.price ?? null,
    },
    {
      key: "tag",
      header: "Tag",
      align: "right",
      cell: (it) => <Change value={quoteOf(it)?.change_pct} kind="pct" />,
      sortValue: (it) => quoteOf(it)?.change_pct ?? null,
    },
    {
      key: "seit",
      header: "Seit Aufnahme",
      align: "right",
      cell: (it) => <Change value={sinceAdded(it, quoteOf(it))} kind="pct" />,
      sortValue: (it) => sinceAdded(it, quoteOf(it)),
      hideBelow: "md",
    },
    {
      key: "ziel",
      header: "Kursziel",
      align: "right",
      cell: (it) => {
        const qv = quoteOf(it);
        if (!it.target_price) return <span className="text-faint">–</span>;
        const dist = qv?.price ? (it.target_price / qv.price - 1) * 100 : null;
        return (
          <div className="flex flex-col items-end">
            <span className="num">{fmtPrice(it.target_price, qv?.currency)}</span>
            {dist !== null ? <span className="num text-xs text-muted">{dist >= 0 ? "noch +" : "noch "}{dist.toFixed(1).replace(".", ",")} %</span> : null}
          </div>
        );
      },
      sortValue: (it) => it.target_price,
      hideBelow: "sm",
    },
    {
      key: "score",
      header: "Score",
      cell: (it) => <ScoreBadge score={it.score?.total ?? null} rating={it.score?.rating} />,
      sortValue: (it) => it.score?.total ?? null,
      hideBelow: "lg",
    },
    {
      key: "termin",
      header: "Zahlen",
      cell: (it) => <span className="text-xs text-muted">{it.next_earnings ? fmtDate(it.next_earnings.date) : "–"}</span>,
      sortValue: (it) => it.next_earnings?.date ?? "",
      hideBelow: "lg",
    },
    {
      key: "alarme",
      header: "Alarme",
      cell: (it) => {
        const active = it.rules.filter((r) => r.active);
        return (
          <button
            type="button"
            className="inline-flex items-center gap-1 rounded-sm text-xs text-muted hover:text-fg"
            onClick={() => setAlarmFor(it)}
            title={active.map((r) => ruleSummary(r)).join("\n") || "Alarm anlegen"}
          >
            <Bell className="size-3.5" aria-hidden />
            <span className="num">{active.length}</span>
            <span className="sr-only">aktive Alarme – Alarm anlegen</span>
          </button>
        );
      },
      sortValue: (it) => it.rules.filter((r) => r.active).length,
      hideBelow: "sm",
    },
    {
      key: "notiz",
      header: "Notiz",
      cell: (it) => <span className="line-clamp-2 max-w-56 text-xs text-muted">{it.note ?? ""}</span>,
      hideBelow: "lg",
    },
    {
      key: "aktionen",
      header: <span className="sr-only">Aktionen</span>,
      srHeader: "Aktionen",
      align: "right",
      cell: (it) => (
        <div className="flex justify-end gap-1">
          <Button size="sm" variant="ghost" onClick={() => setEditItem(it)}>
            Bearbeiten
          </Button>
          <Button
            size="sm"
            variant="ghost"
            aria-label="Entfernen"
            onClick={() => remove.mutate({ itemId: it.id }, { onError: (e) => setError(errorMessage(e)) })}
          >
            <Trash2 className="size-4" aria-hidden />
          </Button>
        </div>
      ),
    },
  ];

  return (
    <Panel
      title={wl.description ?? wl.name}
      actions={
        <>
          <Button size="sm" variant="secondary" onClick={() => setAddOpen(true)}>
            <Plus className="size-4" aria-hidden /> Wert hinzufügen
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setOptionsOpen(true)}>
            <Settings2 className="size-4" aria-hidden /> Einstellungen
          </Button>
        </>
      }
      footer={
        <span>
          Benachrichtigungen: {describeOptions(wl.options)}.{" "}
          <Link href="/alerts?tab=regeln" className="underline-offset-2 hover:underline">
            Alle Regeln
          </Link>
        </span>
      }
    >
      {error ? (
        <p role="alert" className="mb-2 text-sm text-down">
          {error}
        </p>
      ) : null}
      <DataTable
        caption={`Watchlist ${wl.name}`}
        columns={columns}
        rows={wl.items}
        rowKey="id"
        dense
        empty={
          <Empty
            title="Diese Liste ist leer"
            action={
              <Button size="sm" onClick={() => setAddOpen(true)}>
                Wert hinzufügen
              </Button>
            }
          />
        }
      />

      <Dialog open={addOpen} onClose={() => setAddOpen(false)} title="Wert hinzufügen">
        {addOpen ? <ItemForm watchlistId={id} onDone={() => setAddOpen(false)} onCancel={() => setAddOpen(false)} /> : null}
      </Dialog>
      <Dialog open={editItem !== null} onClose={() => setEditItem(null)} title="Eintrag bearbeiten">
        {editItem ? <ItemForm watchlistId={id} item={editItem} onDone={() => setEditItem(null)} onCancel={() => setEditItem(null)} /> : null}
      </Dialog>
      <Dialog open={alarmFor !== null} onClose={() => setAlarmFor(null)} title="Alarm anlegen" size="lg">
        {alarmFor ? (
          <>
            {alarmFor.rules.length ? (
              <ul className="mb-4 divide-y divide-line border-y border-line text-sm">
                {alarmFor.rules.map((r) => (
                  <li key={r.id} className="flex items-center justify-between gap-2 py-1.5">
                    <span className={r.active ? "" : "text-muted line-through"}>
                      {r.kind_label}: {ruleSummary(r)}
                    </span>
                    {r.managed_by ? <span className="text-xs text-faint">Watchlist</span> : null}
                  </li>
                ))}
              </ul>
            ) : null}
            <RuleForm
              instrument={{
                id: alarmFor.instrument_id,
                ticker: quoteOf(alarmFor)?.ticker ?? `#${alarmFor.instrument_id}`,
                name: quoteOf(alarmFor)?.name,
              }}
              onDone={() => setAlarmFor(null)}
              onCancel={() => setAlarmFor(null)}
            />
          </>
        ) : null}
      </Dialog>
      <Dialog open={optionsOpen} onClose={() => setOptionsOpen(false)} title="Watchlist-Einstellungen" size="lg">
        {optionsOpen ? (
          <OptionsForm
            watchlist={wl}
            onDone={() => setOptionsOpen(false)}
            onCancel={() => setOptionsOpen(false)}
            onDelete={() => {
              if (window.confirm(`Watchlist „${wl.name}“ mit ${wl.items.length} Werten und ihren Benachrichtigungen löschen?`)) {
                del.mutate(null, {
                  onSuccess: () => {
                    setOptionsOpen(false);
                    onDeleted();
                  },
                  onError: (e) => setError(errorMessage(e)),
                });
              }
            }}
          />
        ) : null}
      </Dialog>
    </Panel>
  );
}

function sinceAdded(it: WatchlistItemView, q: QuoteView | null): number | null {
  if (!it.added_price || !q?.price || q.freshness?.status === "keine_quelle") return null;
  return (q.price / it.added_price - 1) * 100;
}

function describeOptions(o: WatchlistOptions): string {
  const parts: string[] = [];
  if (o.notify_target) parts.push("Kursziele");
  if (o.notify_news) parts.push("Nachrichten");
  if (o.notify_score) parts.push(`Score ±${o.score_points}`);
  if (o.notify_signals) parts.push("technische Signale");
  if (o.earnings_reminder_days !== null) parts.push(`Zahlen ${o.earnings_reminder_days} T. vorher`);
  if (o.auto_analysis) parts.push("automatische Analysen");
  return parts.length ? parts.join(", ") : "keine";
}

// --------------------------------------------------------------------------- Formulare
function ItemForm({ watchlistId, item, onDone, onCancel }: { watchlistId: number; item?: WatchlistItemView; onDone: () => void; onCancel: () => void }) {
  const [inst, setInst] = useState<{ id: number; ticker: string; name?: string | null } | null>(null);
  const [target, setTarget] = useState(numInput(item?.target_price));
  const [note, setNote] = useState(item?.note ?? "");
  const [err, setErr] = useState<string | null>(null);
  const add = useApiMutation<Record<string, unknown>>("POST", `/v1/watchlists/${watchlistId}/items`, { invalidate: INVALIDATE });
  const upd = useApiMutation<Record<string, unknown>>("PUT", `/v1/watchlists/${watchlistId}/items/${item?.id ?? 0}`, { invalidate: INVALIDATE });
  const m = item ? upd : add;

  function submit(e: FormEvent) {
    e.preventDefault();
    setErr(null);
    const t = parseNum(target);
    if (target.trim() && (t === null || t <= 0)) return setErr("Kursziel: positive Zahl angeben.");
    if (!item && !inst) return setErr("Bitte einen Wert wählen.");
    const body: Record<string, unknown> = { target_price: target.trim() ? t : null, note: note.trim() || null };
    if (!item && inst) body.instrument_id = inst.id;
    m.mutate(body, { onSuccess: onDone, onError: (e2) => setErr(errorMessage(e2)) });
  }

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      {!item ? (
        <Field label="Wert" required>
          <InstrumentSearch value={inst} onChange={setInst} autoFocus />
        </Field>
      ) : null}
      <Field label="Kursziel" hint="Optional. Beim Erreichen erhalten Sie einen Alarm (wenn in den Einstellungen der Liste aktiviert).">
        <Input inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} />
      </Field>
      <Field label="Notiz">
        <Textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} maxLength={4000} />
      </Field>
      {err ? (
        <p role="alert" className="text-sm text-down">
          {err}
        </p>
      ) : null}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onCancel}>
          Abbrechen
        </Button>
        <Button type="submit" loading={m.isPending}>
          {item ? "Speichern" : "Hinzufügen"}
        </Button>
      </div>
    </form>
  );
}

const DEFAULT_OPTIONS: WatchlistOptions = {
  notify_target: true,
  notify_news: false,
  news_min_relevance: 0.6,
  notify_score: false,
  score_points: 10,
  notify_signals: false,
  earnings_reminder_days: null,
  auto_analysis: false,
  priority: "normal",
  channels: ["intern"],
};

export function OptionsForm({
  watchlist,
  onDone,
  onCancel,
  onDelete,
}: {
  watchlist?: WatchlistDetail;
  onDone: (wl: WatchlistDetail) => void;
  onCancel: () => void;
  onDelete?: () => void;
}) {
  const [name, setName] = useState(watchlist?.name ?? "");
  const [description, setDescription] = useState(watchlist?.description ?? "");
  const [o, setO] = useState<WatchlistOptions>(watchlist?.options ?? DEFAULT_OPTIONS);
  const [relevance, setRelevance] = useState(numInput(o.news_min_relevance));
  const [points, setPoints] = useState(numInput(o.score_points));
  const [days, setDays] = useState(o.earnings_reminder_days === null ? "" : String(o.earnings_reminder_days));
  const [err, setErr] = useState<string | null>(null);
  const create = useApiMutation<Record<string, unknown>, WatchlistDetail>("POST", "/v1/watchlists", { invalidate: INVALIDATE });
  const update = useApiMutation<Record<string, unknown>, WatchlistDetail>("PUT", `/v1/watchlists/${watchlist?.id ?? 0}`, { invalidate: INVALIDATE });
  const m = watchlist ? update : create;
  const set = (patch: Partial<WatchlistOptions>) => setO((cur) => ({ ...cur, ...patch }));

  function submit(e: FormEvent) {
    e.preventDefault();
    setErr(null);
    if (!name.trim()) return setErr("Bitte einen Namen angeben.");
    const rel = parseNum(relevance);
    const pts = parseNum(points);
    const d = days.trim() ? parseNum(days) : null;
    if (o.notify_news && (rel === null || rel < 0 || rel > 1)) return setErr("Mindestrelevanz zwischen 0 und 1 angeben.");
    if (o.notify_score && (pts === null || pts < 1 || pts > 100)) return setErr("Score-Punkte zwischen 1 und 100 angeben.");
    if (days.trim() && (d === null || d < 0 || d > 60)) return setErr("Erinnerung: 0 bis 60 Tage.");
    const options = {
      ...o,
      news_min_relevance: rel ?? o.news_min_relevance,
      score_points: pts ?? o.score_points,
      earnings_reminder_days: d === null ? null : Math.round(d),
    };
    m.mutate({ name: name.trim(), description: description.trim() || null, options }, { onSuccess: onDone, onError: (e2) => setErr(errorMessage(e2)) });
  }

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Name" required>
          <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={128} autoFocus={!watchlist} />
        </Field>
        <Field label="Beschreibung">
          <Input value={description} onChange={(e) => setDescription(e.target.value)} maxLength={2000} />
        </Field>
      </div>
      <fieldset className="space-y-3 border-t border-line pt-3">
        <legend className="mb-1 text-xs font-medium uppercase tracking-wide text-muted">Benachrichtigungen für alle Werte</legend>
        <Toggle checked={o.notify_target} onChange={(v) => set({ notify_target: v })} label="Kursziel erreicht" />
        <Toggle checked={o.notify_news} onChange={(v) => set({ notify_news: v })} label="Relevante Nachrichten" description="Nur von seriösen Quellen; Social/Video nur, wenn bestätigt." />
        {o.notify_news ? (
          <Field label="Mindestrelevanz (0–1)">
            <Input inputMode="decimal" value={relevance} onChange={(e) => setRelevance(e.target.value)} className="max-w-32" />
          </Field>
        ) : null}
        <Toggle checked={o.notify_score} onChange={(v) => set({ notify_score: v })} label="Score-Änderungen" />
        {o.notify_score ? (
          <Field label="Ab Veränderung um (Punkte)">
            <Input inputMode="decimal" value={points} onChange={(e) => setPoints(e.target.value)} className="max-w-32" />
          </Field>
        ) : null}
        <Toggle checked={o.notify_signals} onChange={(v) => set({ notify_signals: v })} label="Bestätigte technische Signale" />
        <Field label="Erinnerung an Quartalszahlen (Tage vorher)" hint="Leer = keine Erinnerung">
          <Input inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value)} className="max-w-32" />
        </Field>
        <Toggle
          checked={o.auto_analysis}
          onChange={(v) => set({ auto_analysis: v })}
          label="Automatische Analysen"
          description="Werktags vor Börsenstart und nach einem Alarm wird eine KI-Analyse eingereiht."
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Priorität">
            <Select value={o.priority} onChange={(e) => set({ priority: e.target.value as AlertPriority })} options={PRIORITIES.map((p) => ({ value: p, label: PRIORITY_LABEL[p] }))} />
          </Field>
          <Field label="Kanäle">
            <ChannelPicker value={o.channels} onChange={(c: Channel[]) => set({ channels: c })} />
          </Field>
        </div>
      </fieldset>
      {err ? (
        <p role="alert" className="text-sm text-down">
          {err}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {onDelete ? (
          <Button type="button" variant="danger" onClick={onDelete}>
            <Trash2 className="size-4" aria-hidden /> Watchlist löschen
          </Button>
        ) : (
          <span />
        )}
        <div className="flex gap-2">
          <Button type="button" variant="ghost" onClick={onCancel}>
            Abbrechen
          </Button>
          <Button type="submit" loading={m.isPending}>
            {watchlist ? "Speichern" : "Anlegen"}
          </Button>
        </div>
      </div>
    </form>
  );
}
