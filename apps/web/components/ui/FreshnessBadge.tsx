"use client";
import { AlertTriangle, Clock, FlaskConical, Lock, Moon, Unplug } from "lucide-react";

import { fmtAge, fmtDateTime } from "@/lib/format";
import { cn } from "@/lib/cn";
import { effectiveFreshness, fmtAgo } from "@/lib/live";
import { useNow } from "@/lib/stream";
import type { Freshness } from "@/lib/types/core";

/**
 * Aktualitätsanzeige. Grün + Puls NUR bei Status "live" (nie für veraltete Daten).
 * Altert im Browser weiter (live → verzögert → veraltet, siehe lib/live.ts) und zeigt „vor X s“.
 * Tooltip (title) nennt Anbieter, Zeitpunkte, Verzögerung und Lizenz.
 */
export function FreshnessBadge({ freshness, compact = false, className }: { freshness: Freshness | null | undefined; compact?: boolean; className?: string }) {
  const ticking = freshness?.status === "live" || freshness?.status === "verzoegert";
  const now = useNow(ticking ? 1000 : 30_000);
  const aged = now ? effectiveFreshness(freshness, now) : freshness;
  const f: Freshness = aged ?? {
    status: "keine_quelle",
    label: "Keine Quelle",
    provider: null,
    license: null,
    event_time: null,
    received_at: null,
    delay_minutes: null,
    age_seconds: null,
    unofficial: false,
    market_state: null,
  };
  const details = [
    f.provider ? `Quelle: ${f.provider}` : "Keine Quelle",
    f.event_time ? `Datenzeit: ${fmtDateTime(f.event_time)}` : null,
    f.received_at ? `Empfangen: ${fmtDateTime(f.received_at)}` : null,
    f.delay_minutes ? `Verzögerung: ${f.delay_minutes} Min.` : null,
    f.license ? `Lizenz: ${f.license}` : null,
    f.unofficial ? "Inoffizielle Quelle ohne Lizenz – nur private Nutzung" : null,
    f.hint ?? null,
  ]
    .filter(Boolean)
    .join("\n");

  let icon: React.ReactNode = null;
  let tone = "text-muted";
  let label = f.label;
  const ago = now && (f.status === "live" || f.status === "verzoegert") ? fmtAgo(f.age_seconds) : "";
  if (ago && !compact) label = `${f.label} · ${ago}`;
  switch (f.status) {
    case "live":
      tone = "text-up";
      icon = (
        <span className="relative inline-flex size-2">
          <span className="absolute inline-flex size-full rounded-full bg-up opacity-60 motion-safe:animate-ping" />
          <span className="relative inline-flex size-2 rounded-full bg-up" />
        </span>
      );
      break;
    case "verzoegert":
      icon = <Clock className="size-3" />;
      break;
    case "schluss":
      icon = <Moon className="size-3" />;
      break;
    case "veraltet":
      tone = "text-warn";
      icon = <AlertTriangle className="size-3" />;
      if (f.age_seconds != null) label = `${f.label} · ${fmtAge(f.age_seconds)}`;
      break;
    case "demo":
      tone = "text-accent";
      icon = <FlaskConical className="size-3" />;
      break;
    case "nicht_lizenziert":
      // Quelle ohne Anzeigerecht für diese Rolle: keine Werte, keine Zeitangaben
      tone = "text-faint";
      icon = <Lock className="size-3" />;
      break;
    default:
      tone = "text-faint";
      icon = <Unplug className="size-3" />;
  }
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-xs", tone, className)} title={details} aria-label={`Datenstatus: ${label}. ${details.replace(/\n/g, ". ")}`}>
      <span aria-hidden className="inline-flex items-center">
        {icon}
      </span>
      {compact ? (
        <span aria-hidden className="sr-only sm:not-sr-only">
          {label}
        </span>
      ) : (
        <span aria-hidden>{label}</span>
      )}
      {f.unofficial && !compact ? (
        <span aria-hidden className="rounded border border-line px-1 text-[10px] text-muted">
          inoffiziell
        </span>
      ) : null}
    </span>
  );
}
