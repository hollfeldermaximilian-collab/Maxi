"use client";
import { AlertTriangle, Clock, FlaskConical, Lock, Moon, Unplug } from "lucide-react";
import { useId, useState } from "react";

import { fmtAge, fmtDateTime } from "@/lib/format";
import { cn } from "@/lib/cn";
import { effectiveFreshness, fmtAgo } from "@/lib/live";
import { providerName } from "@/lib/providers";
import { useNow } from "@/lib/stream";
import type { Freshness } from "@/lib/types/core";

/**
 * Aktualitätsanzeige. Grün + Puls NUR bei Status "live" (nie für veraltete Daten).
 * Altert im Browser weiter (live → verzögert → veraltet, siehe lib/live.ts) und zeigt „vor X s“.
 * Die Quelle steht sichtbar daneben (ausführlich immer, kompakt mit `showProvider`); ein Tippen/Klicken
 * öffnet die Einzelheiten (Anbieter, Zeitpunkte, Verzögerung, Lizenz) – auch auf Touch-Geräten.
 */
export function FreshnessBadge({ freshness, compact = false, showProvider = false, className }: { freshness: Freshness | null | undefined; compact?: boolean; showProvider?: boolean; className?: string }) {
  const [open, setOpen] = useState(false);
  const popId = useId();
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
  const pname = providerName(f.provider);
  const explain =
    f.status === "nicht_lizenziert"
      ? `Die Quelle ${pname ?? ""} liefert diesen Wert, die öffentliche Anzeige ist aber nicht lizenziert. Es wird kein Ersatzwert gezeigt.`
      : f.status === "keine_quelle"
        ? "Für diesen Wert ist derzeit keine Datenquelle angebunden. Es wird nichts geschätzt."
        : null;
  const details = [
    pname ? `Quelle: ${pname}` : "Keine Quelle",
    f.event_time ? `Datenzeit: ${fmtDateTime(f.event_time)}` : null,
    f.received_at ? `Empfangen: ${fmtDateTime(f.received_at)}` : null,
    f.delay_minutes ? `Verzögerung: ${f.delay_minutes} Min.` : null,
    f.license ? `Lizenz: ${f.license}` : null,
    f.unofficial ? "Inoffizielle Quelle ohne Lizenz – nur private Nutzung" : null,
    f.hint ?? null,
    explain,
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
  const visibleLabel = !compact && pname ? `${pname} · ${label}` : label;
  return (
    <span className={cn("relative inline-flex", className)}>
      <button
        type="button"
        className={cn("inline-flex items-center gap-1.5 rounded text-left text-xs focus-visible:outline-2 focus-visible:outline-accent", tone)}
        title={details}
        aria-label={`Datenstatus: ${visibleLabel}. ${details.replace(/\n/g, ". ")}`}
        aria-expanded={open}
        aria-controls={open ? popId : undefined}
        onClick={(e) => {
          e.stopPropagation(); // nicht die Tabellenzeile öffnen
          e.preventDefault();
          setOpen((o) => !o);
        }}
        onBlur={() => setOpen(false)}
        onKeyDown={(e) => {
          if (e.key === "Escape") setOpen(false);
        }}
      >
        <span aria-hidden className="inline-flex items-center">
          {icon}
        </span>
        {compact ? (
          showProvider ? (
            <span aria-hidden className="flex flex-col items-end leading-tight">
              <span className="hidden sm:inline">{label}</span>
              {/* Ohne Anbieter steht „Keine Quelle“ schon als Status da – auf schmalen Bildschirmen nur hier */}
              <span className={cn("text-[11px] text-faint", !pname && "sm:hidden")}>{pname ?? "keine Quelle"}</span>
            </span>
          ) : (
            <span aria-hidden className="sr-only sm:not-sr-only">
              {label}
            </span>
          )
        ) : (
          <span aria-hidden>{visibleLabel}</span>
        )}
        {f.unofficial && !compact ? (
          <span aria-hidden className="rounded border border-line px-1 text-[10px] text-muted">
            inoffiziell
          </span>
        ) : null}
      </button>
      {open ? (
        <span
          id={popId}
          role="note"
          className="absolute right-0 top-full z-50 mt-1 w-64 max-w-[80vw] whitespace-pre-line rounded border border-line bg-surface-2 px-2.5 py-2 text-left text-xs text-fg shadow-sm"
        >
          {details}
        </span>
      ) : null}
    </span>
  );
}
