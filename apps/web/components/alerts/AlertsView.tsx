"use client";
/** /alerts – Alarm-Feed, Regeln (Formular über ?neu=regel), Zustellstatus, Benachrichtigungen. */
import { useQueryClient } from "@tanstack/react-query";
import { BellPlus, CheckCheck } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";

import { Button } from "@/components/ui/Button";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { Dialog } from "@/components/ui/Dialog";
import { InstrumentLink } from "@/components/ui/InstrumentLink";
import { PageHeader } from "@/components/ui/PageHeader";
import { Panel } from "@/components/ui/Panel";
import { Segmented } from "@/components/ui/Segmented";
import { Select } from "@/components/ui/Select";
import { Empty, ErrorState, Loading } from "@/components/ui/States";
import { Tabs } from "@/components/ui/Tabs";
import { Toggle } from "@/components/ui/Toggle";
import { errorMessage, keyMatches, useApi, useApiMutation } from "@/lib/api";
import { cn } from "@/lib/cn";
import { fmtDateTime, fmtRelative } from "@/lib/format";
import { useStream } from "@/lib/stream";
import type { AlertCategory, AlertPriority, AlertView, RuleView } from "@/lib/types/alerts";
import type { Page } from "@/lib/types/core";

import { AlertDetail } from "./AlertDetail";
import { EarlyWarningSettings } from "./EarlyWarningSettings";
import { RuleForm, type RuleSaved } from "./RuleForm";
import { SettingsNotifications } from "./SettingsNotifications";
import {
  CategoryBadge,
  CHANNEL_LABEL,
  DeliverySummary,
  fmtCooldown,
  isManaged,
  PRIORITIES,
  PRIORITY_LABEL,
  PriorityBadge,
  ruleSummary,
} from "./shared";

type TabId = "feed" | "regeln" | "einstellungen";

export function AlertsView() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const [tabState, setTab] = useState<TabId | null>(null);
  const [ruleOpenState, setRuleOpen] = useState(false);
  const [editRuleId, setEditRuleId] = useState<number | null>(null);
  const [detailState, setDetail] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // URL-Parameter: ?neu=regel öffnet das Formular, ?id=<n> den Nachvollzug, ?tab=regeln|einstellungen
  const urlTab = params.get("tab");
  const tab: TabId = tabState ?? (urlTab === "regeln" || urlTab === "einstellungen" ? urlTab : "feed");
  const ruleOpen = ruleOpenState || params.get("neu") === "regel";
  const urlId = Number(params.get("id")) || null;
  const detailId = detailState ?? urlId;
  const clearParam = (...keys: string[]) => {
    const p = new URLSearchParams(params.toString());
    let changed = false;
    for (const k of keys) {
      if (p.has(k)) {
        p.delete(k);
        changed = true;
      }
    }
    if (changed) router.replace(p.size ? `${pathname}?${p}` : pathname, { scroll: false });
  };

  const unread = useApi<{ count: number }>("/v1/alerts/unread-count");
  const readAll = useApiMutation<null, { updated: number }>("POST", "/v1/alerts/read-all", { invalidate: ["/v1/alerts"] });

  function onRuleSaved(r: RuleSaved) {
    setRuleOpen(false);
    setEditRuleId(null);
    clearParam("neu");
    setNotice(r.observation?.hint ? `Regel gespeichert. ${r.observation.hint}` : "Regel gespeichert.");
    setTab("regeln");
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Alerts"
        subtitle="Alarme, Regeln und Benachrichtigungen. Datenprobleme werden getrennt von Marktalarmen gemeldet."
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={() => readAll.mutate(null)} loading={readAll.isPending} disabled={!unread.data?.count}>
              <CheckCheck className="size-4" aria-hidden /> Alle gelesen
            </Button>
            <Button size="sm" onClick={() => setRuleOpen(true)}>
              <BellPlus className="size-4" aria-hidden /> Regel anlegen
            </Button>
          </>
        }
      />
      {notice ? (
        <div role="status" className="flex items-start justify-between gap-3 border-l-2 border-accent pl-3 text-sm">
          <span>{notice}</span>
          <button type="button" className="text-xs text-muted hover:text-fg" onClick={() => setNotice(null)}>
            Schließen
          </button>
        </div>
      ) : null}
      <Tabs
        ariaLabel="Bereiche"
        value={tab}
        onChange={(id) => {
          setTab(id as TabId);
          clearParam("tab");
        }}
        tabs={[
          { id: "feed", label: "Alarme", badge: unread.data?.count ? <span className="num">{unread.data.count}</span> : undefined },
          { id: "regeln", label: "Regeln" },
          { id: "einstellungen", label: "Benachrichtigungen" },
        ]}
      />
      {tab === "feed" ? <Feed onOpen={setDetail} /> : null}
      {tab === "regeln" ? <Rules onEdit={setEditRuleId} onNew={() => setRuleOpen(true)} /> : null}
      {tab === "einstellungen" ? (
        <div className="space-y-8">
          <SettingsNotifications />
          <EarlyWarningSettings />
        </div>
      ) : null}

      <Dialog
        open={ruleOpen || editRuleId !== null}
        onClose={() => {
          setRuleOpen(false);
          setEditRuleId(null);
          clearParam("neu");
        }}
        title={editRuleId !== null ? "Regel bearbeiten" : "Alarmregel anlegen"}
        size="lg"
      >
        {editRuleId !== null ? (
          <EditRule id={editRuleId} onDone={onRuleSaved} onCancel={() => setEditRuleId(null)} />
        ) : ruleOpen ? (
          <RuleForm
            onDone={onRuleSaved}
            onCancel={() => {
              setRuleOpen(false);
              clearParam("neu");
            }}
          />
        ) : null}
      </Dialog>

      <Dialog
        open={detailId !== null}
        onClose={() => {
          setDetail(null);
          clearParam("id");
        }}
        title="Alarm im Detail"
        size="lg"
      >
        {detailId !== null ? (
          <AlertDetail
            id={detailId}
            onEditRule={(rid) => {
              setDetail(null);
              clearParam("id");
              setEditRuleId(rid);
            }}
          />
        ) : null}
      </Dialog>
    </div>
  );
}

function EditRule({ id, onDone, onCancel }: { id: number; onDone: (r: RuleSaved) => void; onCancel: () => void }) {
  const q = useApi<RuleView>(`/v1/alerts/rules/${id}`);
  if (q.isLoading) return <Loading rows={4} />;
  if (q.isError || !q.data) return <ErrorState error={q.error} retry={() => void q.refetch()} />;
  return <RuleForm rule={q.data} onDone={onDone} onCancel={onCancel} />;
}

// --------------------------------------------------------------------------- Feed
function Feed({ onOpen }: { onOpen: (id: number) => void }) {
  const qc = useQueryClient();
  const [category, setCategory] = useState<"alle" | AlertCategory>("alle");
  const [priority, setPriority] = useState<"" | AlertPriority>("");
  const [onlyUnread, setOnlyUnread] = useState(false);
  const [limit, setLimit] = useState(50);
  const q = useApi<Page<AlertView>>("/v1/alerts", {
    query: { category: category === "alle" ? null : category, priority: priority || null, unread: onlyUnread || null, limit },
  });
  useStream(["alerts"], () => {
    void qc.invalidateQueries({ predicate: (x) => keyMatches(x.queryKey, ["/v1/alerts"]) });
  });

  return (
    <Panel>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <Segmented
          ariaLabel="Kategorie"
          size="sm"
          value={category}
          onChange={(v) => setCategory(v)}
          options={[
            { value: "alle", label: "Alle" },
            { value: "markt", label: "Markt" },
            { value: "daten", label: "Daten" },
            { value: "system", label: "System" },
          ]}
        />
        <Select
          aria-label="Priorität"
          className="w-40"
          value={priority}
          onChange={(e) => setPriority(e.target.value as AlertPriority | "")}
          options={[{ value: "", label: "Alle Prioritäten" }, ...PRIORITIES.map((p) => ({ value: p, label: PRIORITY_LABEL[p] }))]}
        />
        <Toggle checked={onlyUnread} onChange={setOnlyUnread} label="Nur ungelesene" className="w-48" />
      </div>
      {q.isLoading ? (
        <Loading rows={6} />
      ) : q.isError ? (
        <ErrorState error={q.error} retry={() => void q.refetch()} />
      ) : !q.data?.items.length ? (
        <Empty
          title="Keine Alarme"
          hint={onlyUnread || category !== "alle" || priority ? "Für diese Filter gibt es keine Alarme." : "Legen Sie eine Regel an oder fügen Sie Werte mit Kursziel zur Watchlist hinzu."}
        />
      ) : (
        <>
          <ul className="divide-y divide-line border-y border-line">
            {q.data.items.map((a) => (
              <li key={a.id}>
                <button
                  type="button"
                  onClick={() => onOpen(a.id)}
                  className={cn(
                    "flex w-full flex-col gap-1 py-3 text-left transition-colors duration-150 hover:bg-surface-2 focus-visible:bg-surface-2 sm:flex-row sm:items-start sm:gap-4 sm:px-2",
                  )}
                >
                  <span className="flex shrink-0 items-center gap-2 sm:w-44">
                    <span
                      aria-hidden
                      className={cn("size-2 rounded-full", a.read_at ? "bg-transparent" : "bg-accent")}
                    />
                    <span className="sr-only">{a.read_at ? "gelesen" : "ungelesen"}</span>
                    <PriorityBadge priority={a.priority} />
                    <CategoryBadge category={a.category} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className={cn("block truncate text-sm", a.read_at ? "text-fg" : "font-medium text-fg")}>{a.title}</span>
                    <span className="block truncate text-xs text-muted">{a.message.split("\n")[0]}</span>
                    <DeliverySummary deliveries={a.deliveries} className="mt-1" />
                  </span>
                  <span className="shrink-0 text-xs text-muted sm:w-36 sm:text-right" title={fmtDateTime(a.created_at)}>
                    {fmtRelative(a.created_at)}
                    {a.data_time ? <span className="block text-faint">Daten {fmtDateTime(a.data_time)}</span> : null}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {q.data.next_cursor ? (
            <div className="mt-3 flex justify-center">
              <Button variant="ghost" size="sm" onClick={() => setLimit((l) => Math.min(500, l + 50))} loading={q.isFetching}>
                Mehr laden
              </Button>
            </div>
          ) : null}
          <p className="mt-2 text-xs text-faint">{q.data.total ?? q.data.items.length} Alarme</p>
        </>
      )}
    </Panel>
  );
}

// --------------------------------------------------------------------------- Regeln
function Rules({ onEdit, onNew }: { onEdit: (id: number) => void; onNew: () => void }) {
  const [showManaged, setShowManaged] = useState(true);
  const q = useApi<{ items: RuleView[] }>("/v1/alerts/rules");
  const [error, setError] = useState<string | null>(null);
  const toggle = useApiMutation<{ id: number; active: boolean }>("PUT", (b) => `/v1/alerts/rules/${b.id}`, { invalidate: ["/v1/alerts", "/v1/watchlists"] });
  const del = useApiMutation<{ id: number }>("DELETE", (b) => `/v1/alerts/rules/${b.id}`, { invalidate: ["/v1/alerts", "/v1/watchlists"] });
  const rows = useMemo(() => (q.data?.items ?? []).filter((r) => showManaged || !isManaged(r)), [q.data, showManaged]);

  const columns: Column<RuleView>[] = [
    {
      key: "wert",
      header: "Wert",
      cell: (r) => (r.instrument_id && r.ticker ? <InstrumentLink id={r.instrument_id} ticker={r.ticker} name={r.name} /> : "–"),
      sortValue: (r) => r.ticker ?? "",
    },
    {
      key: "bedingung",
      header: "Bedingung",
      cell: (r) => (
        <div className="min-w-0">
          <div className="text-sm">{r.kind_label}</div>
          <div className="text-xs text-muted">{ruleSummary(r)}</div>
          {isManaged(r) ? <div className="text-xs text-faint">von Watchlist verwaltet</div> : null}
        </div>
      ),
    },
    { key: "prio", header: "Priorität", cell: (r) => <PriorityBadge priority={r.priority} />, sortValue: (r) => PRIORITIES.indexOf(r.priority), hideBelow: "md" },
    {
      key: "kanaele",
      header: "Kanäle · Abkühlung",
      cell: (r) => (
        <span className="text-xs text-muted">
          {r.channels.map((c) => CHANNEL_LABEL[c] ?? c).join(", ")} · {fmtCooldown(r.cooldown_minutes)}
        </span>
      ),
      hideBelow: "lg",
    },
    {
      key: "zustand",
      header: "Zustand",
      cell: (r) => (
        <div className="text-xs">
          {!r.active ? (
            <span className="text-muted">deaktiviert</span>
          ) : r.state.data_issue ? (
            <span className="text-warn" title={r.state.data_issue}>
              ausgesetzt: Datenproblem
            </span>
          ) : r.state.last_error ? (
            <span className="text-down">Fehler bei der Auswertung</span>
          ) : r.state.armed === false ? (
            <span className="text-muted" title={r.state.note ?? undefined}>
              ausgelöst – wartet auf Rückkehr
            </span>
          ) : (
            <span className="text-up">scharf</span>
          )}
          <div className="text-faint">
            {r.state.fired ? `${r.state.fired}× ausgelöst` : "noch nicht ausgelöst"}
            {r.state.suppressed ? ` · ${r.state.suppressed}× unterdrückt` : ""}
          </div>
        </div>
      ),
    },
    {
      key: "zuletzt",
      header: "Zuletzt",
      cell: (r) => <span className="text-xs text-muted">{r.last_triggered_at ? fmtRelative(r.last_triggered_at) : "–"}</span>,
      sortValue: (r) => r.last_triggered_at ?? "",
      hideBelow: "md",
    },
    {
      key: "aktionen",
      header: <span className="sr-only">Aktionen</span>,
      srHeader: "Aktionen",
      align: "right",
      cell: (r) => (
        <div className="flex justify-end gap-1">
          <Button size="sm" variant="ghost" onClick={() => toggle.mutate({ id: r.id, active: !r.active }, { onError: (e) => setError(errorMessage(e)) })}>
            {r.active ? "Aus" : "An"}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => onEdit(r.id)}>
            Bearbeiten
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={isManaged(r)}
            title={isManaged(r) ? "In der Watchlist ausschalten oder hier deaktivieren" : undefined}
            onClick={() => {
              if (window.confirm(`Regel „${r.kind_label}“ für ${r.ticker ?? "–"} löschen?`)) del.mutate({ id: r.id }, { onError: (e) => setError(errorMessage(e)) });
            }}
          >
            Löschen
          </Button>
        </div>
      ),
    },
  ];

  return (
    <Panel
      actions={<Toggle checked={showManaged} onChange={setShowManaged} label="Watchlist-Regeln zeigen" className="w-56" />}
      title={`${rows.length} Regel${rows.length === 1 ? "" : "n"}`}
    >
      {error ? (
        <p role="alert" className="mb-2 text-sm text-down">
          {error}
        </p>
      ) : null}
      {q.isError ? (
        <ErrorState error={q.error} retry={() => void q.refetch()} />
      ) : (
        <DataTable
          caption="Alarmregeln"
          columns={columns}
          rows={rows}
          rowKey="id"
          loading={q.isLoading}
          rowClassName={(r) => (r.active ? undefined : "opacity-60")}
          empty={
            <Empty
              title="Noch keine Regeln"
              hint="Kursschwellen, Prozentbewegungen, Volumen, Nachrichten, Score, Signale und Termine."
              action={
                <Button size="sm" onClick={onNew}>
                  Regel anlegen
                </Button>
              }
            />
          }
        />
      )}
    </Panel>
  );
}
