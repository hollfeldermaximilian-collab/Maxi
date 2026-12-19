"use client";
import { useQueryClient } from "@tanstack/react-query";
import { Bot, Check, Loader2, MessageSquarePlus, Pencil, Send, Trash2, User, Wrench, X } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Disclaimer } from "@/components/ui/Disclaimer";
import { Input } from "@/components/ui/Input";
import { PageHeader } from "@/components/ui/PageHeader";
import { SourceList, type Source } from "@/components/ui/SourceList";
import { Empty, ErrorState, Loading, NotConfigured } from "@/components/ui/States";
import { Textarea } from "@/components/ui/Textarea";
import { api, errorMessage, keyMatches, useApi } from "@/lib/api";
import { cn } from "@/lib/cn";
import { fmtDateTime, fmtRelative } from "@/lib/format";
import type { AssistantStatus, ChatMessage, ChatSource, ChatThread, ChatThreadDetail, ToolCall } from "@/lib/types/ai";

import { postSse } from "./sse";

const TOOL_LABEL: Record<string, string> = {
  search_instruments: "Instrumentensuche",
  get_quote: "Kurs",
  get_price_history: "Kursverlauf",
  get_technicals: "Technik",
  get_fundamentals: "Fundamentaldaten",
  get_score: "Score",
  get_rankings: "Rangliste",
  get_news: "Nachrichten",
  get_macro: "Makro/Regime",
  get_calendar: "Kalender",
  get_portfolio_summary: "Portfolio",
  run_screener: "Screener",
  get_analysis: "Analyse",
};

const STATUS_TEXT: Record<string, string> = {
  verweigert: "abgelehnt",
  budget: "Budget erreicht",
  nicht_konfiguriert: "nicht konfiguriert",
  deaktiviert: "deaktiviert",
  fehler: "Fehler",
  abgebrochen: "abgebrochen",
  blockiert: "zurückgehalten",
};

function toSource(s: ChatSource): Source {
  return {
    label: `[${s.id}] ${s.title}${s.provider ? ` – ${s.provider}` : ""}`,
    url: s.url ?? null,
    as_of: s.as_of ?? null,
    kind: null,
    credibility: s.credibility ?? null,
    credibility_label: s.credibility_label ?? (s.kind === "news" ? "unbekannt" : null),
  };
}

function ToolList({ calls, live = false }: { calls: (ToolCall & { state?: string })[]; live?: boolean }) {
  const [open, setOpen] = useState(live);
  if (!calls.length) return null;
  return (
    <div className="text-xs text-muted">
      <button type="button" className="inline-flex items-center gap-1 hover:text-fg" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <Wrench className="size-3.5" aria-hidden /> Werkzeuge ({calls.length}) – nur lesend
      </button>
      {open ? (
        <ul className="mt-1 space-y-0.5 pl-5">
          {calls.map((c, i) => (
            <li key={i} className="flex flex-wrap items-center gap-x-2">
              {c.state === "laeuft" ? (
                <Loader2 className="size-3 animate-spin" aria-label="läuft" />
              ) : c.ok ? (
                <Check className="size-3 text-up" aria-label="erfolgreich" />
              ) : (
                <X className="size-3 text-down" aria-label="fehlgeschlagen" />
              )}
              <span className="text-fg">{TOOL_LABEL[c.name] ?? c.name}</span>
              <span className="num text-faint">{Object.values(c.input ?? {}).filter((v) => typeof v !== "object").join(", ")}</span>
              {c.summary ? <span>– {c.summary}</span> : null}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function MessageView({ m }: { m: ChatMessage }) {
  const isUser = m.role === "user";
  return (
    <li className={cn("flex gap-3", isUser && "flex-row-reverse")}>
      <span className={cn("mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full border border-line", isUser ? "text-muted" : "text-accent")}>
        {isUser ? <User className="size-4" aria-label="Du" /> : <Bot className="size-4" aria-label="Assistent" />}
      </span>
      <div className={cn("min-w-0 max-w-[48rem] space-y-2", isUser && "text-right")}>
        <div className={cn("inline-block whitespace-pre-line rounded-md px-3 py-2 text-left text-sm leading-relaxed", isUser ? "bg-surface-2 text-fg" : "text-fg")}>
          {m.content}
        </div>
        {!isUser ? (
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2 text-xs text-faint">
              <span className="num">{fmtDateTime(m.created_at)}</span>
              {m.status !== "ok" ? <Badge tone="warning">{STATUS_TEXT[m.status] ?? m.status}</Badge> : null}
              {m.model ? <span>{m.model}</span> : null}
            </div>
            <ToolList calls={m.tool_calls} />
            {m.sources.length ? <SourceList sources={m.sources.map(toSource)} /> : null}
          </div>
        ) : null}
      </div>
    </li>
  );
}

function ThreadItem({ t, active, onSelect }: { t: ChatThread; active: boolean; onSelect: () => void }) {
  const qc = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(t.title);
  const refresh = () => qc.invalidateQueries({ predicate: (q) => keyMatches(q.queryKey, ["/v1/assistant/threads"]) });
  return (
    <li className={cn("group flex items-center gap-1 border-l-2 px-2 py-1.5", active ? "border-accent bg-surface-2" : "border-transparent hover:bg-surface-2")}>
      {editing ? (
        <form
          className="flex flex-1 items-center gap-1"
          onSubmit={async (e) => {
            e.preventDefault();
            await api(`/v1/assistant/threads/${t.id}`, { method: "PATCH", body: { title } });
            setEditing(false);
            await refresh();
          }}
        >
          <Input value={title} onChange={(e) => setTitle(e.target.value)} aria-label="Titel" className="h-7 text-xs" autoFocus />
          <Button size="sm" variant="ghost" type="submit" aria-label="Speichern">
            <Check className="size-3.5" aria-hidden />
          </Button>
        </form>
      ) : (
        <button type="button" onClick={onSelect} className="min-w-0 flex-1 text-left" aria-current={active ? "true" : undefined}>
          <span className="block truncate text-sm text-fg">{t.title}</span>
          <span className="block text-xs text-faint">{fmtRelative(t.updated_at)}</span>
        </button>
      )}
      {!editing ? (
        <span className="flex opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
          <Button size="sm" variant="ghost" aria-label="Umbenennen" onClick={() => setEditing(true)}>
            <Pencil className="size-3.5" aria-hidden />
          </Button>
          <Button
            size="sm"
            variant="ghost"
            aria-label="Löschen"
            onClick={async () => {
              if (!window.confirm(`Unterhaltung „${t.title}“ löschen?`)) return;
              await api(`/v1/assistant/threads/${t.id}`, { method: "DELETE" });
              await refresh();
            }}
          >
            <Trash2 className="size-3.5" aria-hidden />
          </Button>
        </span>
      ) : null}
    </li>
  );
}

type Live = { text: string; tools: (ToolCall & { state?: string })[]; state: string };

export function AssistantView() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const qc = useQueryClient();
  const threadParam = params.get("thread");
  const [threadId, setThreadId] = useState<number | null>(threadParam ? Number(threadParam) : null);
  const [input, setInput] = useState(params.get("q") ?? "");
  const [pending, setPending] = useState<string | null>(null);
  const [live, setLive] = useState<Live | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const status = useApi<AssistantStatus>("/v1/assistant/status", { refetchInterval: 60_000 });
  const threads = useApi<{ items: ChatThread[] }>("/v1/assistant/threads");
  const detail = useApi<ChatThreadDetail>(threadId ? `/v1/assistant/threads/${threadId}` : null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [detail.data?.messages.length, live?.text, live?.tools.length, pending]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const selectThread = (id: number | null) => {
    setThreadId(id);
    setLive(null);
    setError(null);
    const sp = new URLSearchParams(params.toString());
    sp.delete("q");
    if (id === null) sp.delete("thread");
    else sp.set("thread", String(id));
    router.replace(`${pathname}${sp.toString() ? `?${sp}` : ""}`, { scroll: false });
  };

  const refresh = () => qc.invalidateQueries({ predicate: (q) => keyMatches(q.queryKey, ["/v1/assistant/threads"]) });

  const send = async () => {
    const text = input.trim();
    if (!text || pending) return;
    setError(null);
    setPending(text);
    setInput("");
    setLive({ text: "", tools: [], state: "angenommen" });
    let id = threadId;
    try {
      if (!id) {
        const t = await api<ChatThread>("/v1/assistant/threads", { method: "POST", body: {} });
        id = t.id;
        setThreadId(id);
        const sp = new URLSearchParams(params.toString());
        sp.delete("q");
        sp.set("thread", String(id));
        router.replace(`${pathname}?${sp}`, { scroll: false });
      }
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      await postSse(
        `/v1/assistant/threads/${id}/messages`,
        { content: text },
        (ev) => {
          const d = ev.data as Record<string, unknown>;
          if (ev.event === "status") setLive((l) => (l ? { ...l, state: String(d.state ?? l.state) } : l));
          else if (ev.event === "text") setLive((l) => (l ? { ...l, text: String(d.text ?? "") } : l));
          else if (ev.event === "tool")
            setLive((l) => {
              if (!l) return l;
              const call = d as unknown as ToolCall & { state?: string };
              const idx = l.tools.findIndex((t) => t.name === call.name && t.state === "laeuft");
              const tools = [...l.tools];
              if (call.state === "fertig" && idx >= 0) tools[idx] = call;
              else tools.push(call);
              return { ...l, tools };
            });
          else if (ev.event === "error") setError(String(d.message ?? "Fehler"));
        },
        ctrl.signal,
      );
    } catch (e) {
      if ((e as Error)?.name !== "AbortError") setError(errorMessage(e));
    } finally {
      setPending(null);
      setLive(null);
      abortRef.current = null;
      await refresh();
    }
  };

  const st = status.data;
  const usable = st?.available ?? false;
  const messages = detail.data?.messages ?? [];

  return (
    <div className="space-y-4">
      <PageHeader
        title="Assistent"
        subtitle="Fragen zu Märkten, Instrumenten und Analysen. Nur lesende Werkzeuge, keine Orders, keine Anlageberatung."
        meta={st ? <span className="text-xs text-muted">{usable ? `${st.model ?? "Modell"} · Werkzeuge: ${st.tools.length}` : "nicht verfügbar"}</span> : null}
      />
      {st && !usable ? (
        st.reason === "nicht_konfiguriert" ? (
          <NotConfigured
            reason={st.explanation ?? "Kein Anthropic-API-Schlüssel hinterlegt."}
            action="Einstellungen › Datenquellen & Schlüssel"
            href="/einstellungen?tab=datenquellen"
          />
        ) : (
          <NotConfigured reason={st.explanation ?? st.reason_text ?? "Der Assistent ist derzeit nicht verfügbar."} action="Einstellungen › KI & Budget" href="/einstellungen?tab=ki" />
        )
      ) : null}
      <div className="grid gap-4 lg:grid-cols-[16rem_minmax(0,1fr)]">
        <aside className="min-w-0 border-t border-line pt-2" aria-label="Unterhaltungen">
          <Button size="sm" variant="secondary" className="mb-2 w-full" onClick={() => selectThread(null)}>
            <MessageSquarePlus className="size-4" aria-hidden /> Neue Unterhaltung
          </Button>
          {threads.isLoading ? (
            <Loading rows={4} />
          ) : threads.error ? (
            <ErrorState error={threads.error} retry={() => threads.refetch()} />
          ) : threads.data?.items.length ? (
            <ul className="space-y-0.5">
              {threads.data.items.map((t) => (
                <ThreadItem key={t.id} t={t} active={t.id === threadId} onSelect={() => selectThread(t.id)} />
              ))}
            </ul>
          ) : (
            <p className="text-xs text-faint">Noch keine Unterhaltungen.</p>
          )}
        </aside>
        <section className="flex min-h-[28rem] min-w-0 flex-col border-t border-line pt-3" aria-label="Unterhaltung">
          <div className="flex-1 space-y-4" aria-live="polite">
            {threadId && detail.isLoading ? (
              <Loading rows={5} />
            ) : threadId && detail.error ? (
              <ErrorState error={detail.error} retry={() => detail.refetch()} />
            ) : !messages.length && !pending ? (
              <Empty
                title="Frag den Assistenten"
                hint="Zum Beispiel: „Wie ist die Nachrichtenlage zu SAP und wie seriös sind die Quellen?“ oder „Welche DAX-Werte haben einen Score über 70?“"
              />
            ) : (
              <ul className="space-y-5">
                {messages.map((m) => (
                  <MessageView key={m.id} m={m} />
                ))}
                {pending ? (
                  <>
                    <MessageView
                      m={{ id: -1, thread_id: threadId ?? 0, role: "user", content: pending, tool_calls: [], sources: [], status: "ok", model: null, cost_usd: null, created_at: new Date().toISOString() }}
                    />
                    <li className="flex gap-3">
                      <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full border border-line text-accent">
                        <Loader2 className="size-4 animate-spin" aria-label="Assistent arbeitet" />
                      </span>
                      <div className="min-w-0 space-y-2 text-sm">
                        {live?.text ? <p className="whitespace-pre-line text-muted">{live.text}</p> : <p className="text-muted">Denkt nach …</p>}
                        <ToolList calls={live?.tools ?? []} live />
                      </div>
                    </li>
                  </>
                ) : null}
              </ul>
            )}
            <div ref={bottomRef} />
          </div>
          {error ? (
            <p className="mt-2 text-sm text-down" role="alert">
              {error}
            </p>
          ) : null}
          <form
            className="mt-3 flex items-end gap-2 border-t border-line pt-3"
            onSubmit={(e) => {
              e.preventDefault();
              void send();
            }}
          >
            <Textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void send();
                }
              }}
              rows={2}
              maxLength={8000}
              placeholder={usable ? "Frage eingeben (Enter senden, Umschalt+Enter neue Zeile)" : "Assistent nicht verfügbar"}
              aria-label="Frage an den Assistenten"
              disabled={!usable || Boolean(pending)}
              className="flex-1"
            />
            <Button type="submit" disabled={!usable || !input.trim() || Boolean(pending)} loading={Boolean(pending)} aria-label="Senden">
              <Send className="size-4" aria-hidden />
            </Button>
          </form>
          <Disclaimer kind="analyse" className="mt-2" />
        </section>
      </div>
    </div>
  );
}
