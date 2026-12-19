"use client";
import { ArrowDown, ArrowUp, Eye, EyeOff, GripVertical, LayoutGrid, RotateCcw } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";

import { Button } from "@/components/ui/Button";
import { Disclaimer } from "@/components/ui/Disclaimer";
import { PageHeader } from "@/components/ui/PageHeader";
import { Panel } from "@/components/ui/Panel";
import { Select } from "@/components/ui/Select";
import { Empty } from "@/components/ui/States";
import { cn } from "@/lib/cn";
import { allows } from "@/lib/access";
import { usePrefs } from "@/lib/prefs";
import { useViewer } from "@/lib/session";

import {
  EMPTY_PREFS,
  isVisible,
  move,
  moveTo,
  orderedModules,
  sanitizePrefs,
  setSize,
  setVisible,
  SIZE_CLASS,
  SIZE_LABEL,
  sizeOf,
  type LayoutPrefs,
} from "./layout";
import { ModuleBoundary } from "./ModuleBoundary";
import { AREAS, allModules, moduleAccess } from "./registry";
import type { DashboardModule } from "./types";

function areaOf(id: string): string {
  return AREAS.find((a) => a.modules.some((m) => m.id === id))?.label ?? "";
}

export function Dashboard() {
  const router = useRouter();
  const params = useSearchParams();
  const { prefs: allPrefs, setPref } = usePrefs();
  const viewer = useViewer();
  // Öffentliche Startseite ohne Top 10, Ideen, KI und persönliche Module
  const all = useMemo(() => allModules().filter((m) => allows(viewer, moduleAccess(m.id))), [viewer]);
  const saved = useMemo(() => sanitizePrefs(allPrefs.dashboard ?? EMPTY_PREFS), [allPrefs.dashboard]);
  const [editingState, setEditing] = useState(false);
  const editing = editingState || params.get("anpassen") === "1";
  const [dragId, setDragId] = useState<string | null>(null);

  const save = (p: LayoutPrefs) => void setPref("dashboard", p);
  const ordered = orderedModules(all, saved);
  const visible = ordered.filter((m) => isVisible(m, saved));

  const finishEditing = () => {
    setEditing(false);
    if (params.get("anpassen")) router.replace("/");
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Übersicht"
        subtitle={
          viewer === "owner"
            ? "Märkte, Ideen, Portfolio und Warnungen auf einen Blick. Alle Werte mit Quelle und Datenzeitpunkt."
            : viewer === "user"
              ? "Märkte sowie Ihre Watchlists, Portfolios und Alarme auf einen Blick. Alle Werte mit Quelle und Datenzeitpunkt."
              : "Märkte, Wirtschaft und Nachrichten auf einen Blick. Alle Werte mit Quelle und Datenzeitpunkt."
        }
        actions={
          <Button variant={editing ? "primary" : "secondary"} size="sm" onClick={() => (editing ? finishEditing() : setEditing(true))} aria-pressed={editing}>
            <LayoutGrid aria-hidden /> {editing ? "Fertig" : "Anpassen"}
          </Button>
        }
      />

      {editing ? (
        <Panel
          title="Module anordnen"
          actions={
            <Button variant="ghost" size="sm" onClick={() => save(EMPTY_PREFS)}>
              <RotateCcw aria-hidden /> Standard
            </Button>
          }
        >
          {ordered.length === 0 ? (
            <Empty title="Noch keine Module verfügbar" hint="Die Fachbereiche stellen ihre Übersicht-Module bereit, sobald sie eingerichtet sind." />
          ) : (
            <>
              <p className="mb-2 text-xs text-muted">Ziehen oder mit den Pfeiltasten-Schaltflächen verschieben. Einstellungen werden gespeichert.</p>
              <ol className="divide-y divide-line border-y border-line">
                {ordered.map((m, i) => {
                  const vis = isVisible(m, saved);
                  return (
                    <li
                      key={m.id}
                      draggable
                      onDragStart={(e) => {
                        setDragId(m.id);
                        e.dataTransfer.effectAllowed = "move";
                      }}
                      onDragOver={(e) => {
                        if (dragId) e.preventDefault();
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        if (dragId) save(moveTo(saved, all, dragId, m.id));
                        setDragId(null);
                      }}
                      onDragEnd={() => setDragId(null)}
                      className={cn("flex flex-wrap items-center gap-2 py-2", dragId === m.id && "opacity-50", !vis && "text-muted")}
                    >
                      <GripVertical className="size-4 cursor-grab text-faint" aria-hidden />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm">{m.title}</div>
                        <div className="truncate text-xs text-faint">
                          {areaOf(m.id)} · {m.description}
                        </div>
                      </div>
                      <div className="flex items-center gap-1">
                        <Select
                          aria-label={`Größe von ${m.title}`}
                          className="w-32"
                          value={sizeOf(m, saved)}
                          onChange={(e) => save(setSize(saved, m.id, e.target.value as DashboardModule["size"]))}
                          options={(["s", "m", "l", "xl"] as const).map((s) => ({ value: s, label: SIZE_LABEL[s] }))}
                        />
                        <Button size="sm" variant="ghost" aria-label={`${m.title} nach oben`} disabled={i === 0} onClick={() => save(move(saved, all, m.id, -1))}>
                          <ArrowUp aria-hidden />
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={`${m.title} nach unten`}
                          disabled={i === ordered.length - 1}
                          onClick={() => save(move(saved, all, m.id, 1))}
                        >
                          <ArrowDown aria-hidden />
                        </Button>
                        <Button size="sm" variant="ghost" aria-pressed={vis} onClick={() => save(setVisible(saved, m.id, !vis))}>
                          {vis ? <Eye aria-hidden /> : <EyeOff aria-hidden />}
                          <span className="w-16 text-left">{vis ? "sichtbar" : "verborgen"}</span>
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ol>
            </>
          )}
        </Panel>
      ) : null}

      {visible.length === 0 && !editing ? (
        <Empty
          title={all.length ? "Alle Module sind ausgeblendet" : "Noch keine Module verfügbar"}
          hint={
            all.length
              ? "Über „Anpassen“ lassen sich Module wieder einblenden."
              : "Sobald Datenquellen und Fachbereiche eingerichtet sind, erscheinen hier Indizes, Top-Ideen, Nachrichten und Warnungen."
          }
          action={
            all.length ? (
              <Button size="sm" onClick={() => setEditing(true)}>
                Anpassen
              </Button>
            ) : null
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-x-6 gap-y-6 md:grid-cols-6 xl:grid-cols-12">
          {visible.map((m) => (
            <Panel key={m.id} id={`modul-${m.id}`} title={m.title} className={cn("motion-safe:animate-fade-in", SIZE_CLASS[sizeOf(m, saved)])}>
              <ModuleBoundary title={m.title}>
                <m.Component />
              </ModuleBoundary>
            </Panel>
          ))}
        </div>
      )}

      <Disclaimer kind="analyse" />
    </div>
  );
}
