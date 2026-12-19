"use client";
/**
 * Zugangscodes („Börsenpass“) – nur für den Inhaber. Freie Codes lassen sich kopieren und benennen;
 * eingelöste zeigen das gemerkte Gerät. Sperren nimmt dem Gerät sofort den Zugang.
 */
import { useQueryClient } from "@tanstack/react-query";
import { Ban, Check, Copy, Pencil, Plus, Ticket } from "lucide-react";
import { useState } from "react";

import { Badge, Button, ErrorState, Input, Loading, Panel, type BadgeTone } from "@/components/ui";
import { api, ApiError, useApi } from "@/lib/api";
import { fmtDateTime, fmtRelative } from "@/lib/format";

type Device = { name: string; since: string | null; last_seen_at: string | null; active: boolean };
export type AccessCodeItem = {
  id: number;
  code: string | null;
  hint: string;
  label: string | null;
  status: "frei" | "eingeloest" | "gesperrt";
  created_at: string | null;
  redeemed_at: string | null;
  revoked_at: string | null;
  device: Device | null;
};
type AccessCodeList = {
  name: string;
  private: boolean;
  counts: Record<AccessCodeItem["status"], number>;
  items: AccessCodeItem[];
};

const KEY = "/v1/access-codes";
const STATUS: Record<AccessCodeItem["status"], { label: string; tone: BadgeTone }> = {
  frei: { label: "frei", tone: "positive" },
  eingeloest: { label: "eingelöst", tone: "info" },
  gesperrt: { label: "gesperrt", tone: "neutral" },
};

function errText(e: unknown): string {
  return e instanceof ApiError ? e.message : "Unbekannter Fehler – bitte erneut versuchen.";
}

function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <Button
      size="sm"
      variant="ghost"
      aria-label="Code kopieren"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          window.setTimeout(() => setDone(false), 1500);
        } catch {
          window.prompt("Code kopieren:", text);
        }
      }}
    >
      {done ? <Check aria-hidden /> : <Copy aria-hidden />}
      <span className="hidden sm:inline">{done ? "Kopiert" : "Kopieren"}</span>
    </Button>
  );
}

function CodeRow({ item, onChanged }: { item: AccessCodeItem; onChanged: () => Promise<void> }) {
  const [editing, setEditing] = useState(false);
  const [label, setLabel] = useState(item.label ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const st = STATUS[item.status];

  const saveLabel = async () => {
    setBusy(true);
    setError(null);
    try {
      await api(`${KEY}/${item.id}`, { method: "PATCH", body: { label: label.trim() || null } });
      setEditing(false);
      await onChanged();
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  };

  const revoke = async () => {
    const who = item.label ? `„${item.label}“` : `Nr. ${item.id}`;
    const msg =
      item.status === "eingeloest"
        ? `Börsenpass ${who} sperren? Das Gerät verliert sofort den Zugang.`
        : `Börsenpass ${who} sperren? Er lässt sich danach nicht mehr einlösen.`;
    if (!window.confirm(msg)) return;
    setBusy(true);
    setError(null);
    try {
      await api(`${KEY}/${item.id}/revoke`, { method: "POST" });
      await onChanged();
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <li className="flex flex-col gap-2 border-b border-line py-3 last:border-b-0">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="num w-9 shrink-0 text-xs text-faint">#{item.id}</span>
        <span className={item.code ? "num font-mono text-sm tracking-wider text-fg" : "num font-mono text-sm text-faint"}>
          {item.code ?? `MPI-····-····-${item.hint}`}
        </span>
        <Badge tone={st.tone}>{st.label}</Badge>
        {editing ? (
          <form
            className="flex items-center gap-1.5"
            onSubmit={(e) => {
              e.preventDefault();
              void saveLabel();
            }}
          >
            <Input
              aria-label="Name für diesen Börsenpass"
              value={label}
              maxLength={64}
              placeholder="z. B. Jonas"
              onChange={(e) => setLabel(e.target.value)}
              className="h-7 w-36 text-xs"
              autoFocus
            />
            <Button size="sm" type="submit" loading={busy}>
              Speichern
            </Button>
          </form>
        ) : (
          <span className="text-sm text-muted">{item.label ?? <span className="text-faint">ohne Namen</span>}</span>
        )}
        <span className="ml-auto flex items-center gap-1">
          {item.code ? <CopyButton text={item.code} /> : null}
          {item.status !== "gesperrt" && !editing ? (
            <Button size="sm" variant="ghost" aria-label="Namen ändern" onClick={() => setEditing(true)}>
              <Pencil aria-hidden />
            </Button>
          ) : null}
          {item.status !== "gesperrt" ? (
            <Button size="sm" variant="ghost" aria-label="Sperren" onClick={() => void revoke()} disabled={busy}>
              <Ban aria-hidden />
              <span className="hidden sm:inline">Sperren</span>
            </Button>
          ) : null}
        </span>
      </div>
      {item.device ? (
        <p className="pl-12 text-xs text-muted">
          {item.device.name} · eingelöst {fmtDateTime(item.redeemed_at)} · zuletzt aktiv {fmtRelative(item.device.last_seen_at)}
          {item.device.active ? null : <span className="text-faint"> · abgemeldet</span>}
        </p>
      ) : item.status === "eingeloest" ? (
        <p className="pl-12 text-xs text-muted">eingelöst {fmtDateTime(item.redeemed_at)} · Gerät abgemeldet</p>
      ) : null}
      {error ? (
        <p role="alert" className="pl-12 text-xs text-down">
          {error}
        </p>
      ) : null}
    </li>
  );
}

export function AccessCodesTab() {
  const qc = useQueryClient();
  const q = useApi<AccessCodeList>(KEY);
  const [count, setCount] = useState(1);
  const [name, setName] = useState("");
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);

  const refresh = async () => {
    await qc.invalidateQueries({ queryKey: [KEY] });
  };

  const create = async () => {
    setCreating(true);
    setError(null);
    try {
      await api(KEY, { method: "POST", body: { count, label: name.trim() || null } });
      setName("");
      setCount(1);
      await refresh();
    } catch (e) {
      setError(errText(e));
    } finally {
      setCreating(false);
    }
  };

  if (q.isPending) return <Loading rows={6} />;
  if (q.isError) return <ErrorState error={q.error} retry={() => void q.refetch()} />;
  const data = q.data;
  const items = [...data.items].sort((a, b) => {
    const order = { frei: 0, eingeloest: 1, gesperrt: 2 } as const;
    return order[a.status] - order[b.status] || a.id - b.id;
  });
  const visible = showAll ? items : items.filter((i) => i.status !== "gesperrt");
  const hidden = items.length - visible.length;

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-md border border-line-strong bg-surface">
          <Ticket className="size-4 text-accent" aria-hidden />
        </span>
        <div className="text-sm text-muted">
          <p className="text-fg">
            {data.counts.frei} frei · {data.counts.eingeloest} eingelöst · {data.counts.gesperrt} gesperrt
          </p>
          <p>
            Gib einen freien Börsenpass persönlich weiter (z. B. per Nachricht). Er funktioniert genau einmal: Wer ihn auf
            malinpaulainvestieren.com eingibt, kommt hinein – und dieses Gerät bleibt gemerkt. Ein zweites Gerät kommt mit demselben Code
            nicht hinein.
          </p>
          {!data.private ? (
            <p className="mt-2 text-warn">
              Hinweis: Die Seite läuft gerade öffentlich (PRIVATE_MODE=false) – Codes werden dann nicht gebraucht.
            </p>
          ) : null}
        </div>
      </div>

      <Panel title="Neue Börsenpässe">
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void create();
          }}
        >
          <label className="flex flex-col gap-1 text-xs text-muted">
            Anzahl
            <Input
              type="number"
              min={1}
              max={20}
              value={count}
              onChange={(e) => setCount(Math.max(1, Math.min(20, Number(e.target.value) || 1)))}
              className="w-20"
            />
          </label>
          <label className="flex flex-col gap-1 text-xs text-muted">
            Name (optional)
            <Input value={name} maxLength={64} placeholder="z. B. Jonas" onChange={(e) => setName(e.target.value)} className="w-48" />
          </label>
          <Button type="submit" variant="primary" loading={creating}>
            <Plus aria-hidden /> Erzeugen
          </Button>
        </form>
        {error ? (
          <p role="alert" className="mt-2 text-xs text-down">
            {error}
          </p>
        ) : null}
      </Panel>

      <Panel
        title="Alle Börsenpässe"
        actions={
          hidden > 0 || showAll ? (
            <Button size="sm" variant="ghost" onClick={() => setShowAll((s) => !s)}>
              {showAll ? "Gesperrte ausblenden" : `Gesperrte zeigen (${hidden})`}
            </Button>
          ) : null
        }
      >
        <ul>
          {visible.map((item) => (
            <CodeRow key={`${item.id}-${item.status}-${item.label ?? ""}`} item={item} onChanged={refresh} />
          ))}
        </ul>
      </Panel>
    </div>
  );
}
