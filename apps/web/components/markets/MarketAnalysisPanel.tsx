"use client";
import { ChevronRight, ExternalLink, Lock } from "lucide-react";

import { Badge } from "@/components/ui/Badge";
import { isLicenseLocked, LicenseLocked } from "@/components/ui/Locked";
import { Panel } from "@/components/ui/Panel";
import { Empty, ErrorState, Loading } from "@/components/ui/States";
import { cn } from "@/lib/cn";
import { fmtDate, fmtDateTime } from "@/lib/format";
import type { AnalysisFact, AnalysisSection, AnalysisSource, MarketAnalysis } from "@/lib/types/markets";

import { useMarketAnalysis } from "./hooks";

type Focus = "aktien" | "etf" | "zinsen" | "konjunktur" | "devisen" | "rohstoffe" | "krypto" | "nachrichten";

function sourceTime(s: AnalysisSource): string | null {
  if (!s.as_of) return null;
  // Makroreihen: Bezugsperiode (Datum); Kurse/Meldungen: Zeitpunkt
  return s.kind === "macro" ? fmtDate(s.as_of) : fmtDateTime(s.as_of);
}

/** Sichtbare Quellenangabe je Aussage: Herausgeber (verlinkt), Reihe/Wert und Datenstand. */
export function SourceLine({ sources, className }: { sources?: AnalysisSource[]; className?: string }) {
  if (!sources?.length) return <span className={cn("text-xs text-faint", className)}>Ohne Quellenangabe</span>;
  return (
    <span className={cn("flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-faint", className)}>
      <span className="sr-only">Quellen:</span>
      {sources.map((s, i) => {
        const name = s.kind === "news" ? s.label || s.provider_name : s.provider_name;
        const extra = [s.kind === "news" ? null : s.label, sourceTime(s)].filter(Boolean).join(" · ");
        return (
          <span key={i} className="inline-flex min-w-0 items-baseline gap-1">
            <span aria-hidden>Quelle:</span>
            {s.url ? (
              <a href={s.url} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-0.5 text-muted underline decoration-line underline-offset-2 hover:text-fg">
                {name}
                <ExternalLink className="size-3 shrink-0" aria-hidden />
              </a>
            ) : (
              <span className="text-muted">{name}</span>
            )}
            {extra ? <span className="min-w-0 break-words">· {extra}</span> : null}
          </span>
        );
      })}
    </span>
  );
}

function FactList({ facts }: { facts: AnalysisFact[] }) {
  return (
    <ul className="divide-y divide-line">
      {facts.map((f, i) => (
        <li key={i} className="flex flex-col gap-1 py-2">
          <span className="text-sm text-fg">
            {f.text}
            {f.derived ? (
              <span className="ml-1.5 align-middle text-[10px] uppercase tracking-wide text-faint" title="Eigene Berechnung aus den genannten Quellen">
                berechnet
              </span>
            ) : null}
          </span>
          <SourceLine sources={f.sources} />
        </li>
      ))}
    </ul>
  );
}

function SectionBlock({ s, open }: { s: AnalysisSection; open: boolean }) {
  const empty = !s.facts.length;
  return (
    <details open={open} className="group border-b border-line last:border-b-0">
      <summary className="flex cursor-pointer list-none items-start gap-2 py-2.5 [&::-webkit-details-marker]:hidden">
        <ChevronRight className="mt-0.5 size-4 shrink-0 text-faint transition-transform group-open:rotate-90" aria-hidden />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium text-fg">{s.title}</span>
            {s.hidden ? (
              <span className="inline-flex items-center gap-1 text-xs text-faint">
                <Lock className="size-3" aria-hidden /> {s.hidden} nur mit Lizenz
              </span>
            ) : null}
          </span>
          <span className={cn("text-xs", empty ? "text-faint" : "text-muted")}>
            {s.summary ?? (empty ? (s.hidden ? "Keine öffentlich anzeigbaren Daten" : s.missing[0] ?? "Derzeit keine Daten") : `${s.facts.length} Angaben`)}
          </span>
        </span>
      </summary>
      <div className="pb-3 pl-6">
        {s.facts.length ? <FactList facts={s.facts} /> : null}
        {s.hidden_reason ? (
          <p className="mt-2 flex items-start gap-1.5 text-xs text-faint">
            <Lock className="mt-0.5 size-3 shrink-0" aria-hidden />
            <span>{s.hidden_reason} Werte werden nie geschätzt oder ersetzt.</span>
          </p>
        ) : null}
        {s.missing.length && !(empty && !s.hidden && s.missing.length === 1) ? (
          <p className="mt-2 text-xs text-faint">
            <span className="font-medium text-muted">Fehlt: </span>
            {s.missing.join(" · ")}
          </p>
        ) : null}
      </div>
    </details>
  );
}

function SourceIndex({ sources }: { sources: AnalysisSource[] }) {
  if (!sources.length) return null;
  return (
    <div className="space-y-1.5">
      <h3 className="text-xs font-medium text-fg">Quellen dieser Analyse</h3>
      <ul className="space-y-1 text-xs text-muted">
        {sources.map((s, i) => (
          <li key={i} className="flex flex-wrap items-baseline gap-x-2">
            {s.url ? (
              <a href={s.url} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-0.5 underline decoration-line underline-offset-2 hover:text-fg">
                {s.provider_name}
                <ExternalLink className="size-3" aria-hidden />
              </a>
            ) : (
              <span>{s.provider_name}</span>
            )}
            {s.label ? <span className="text-faint">{s.label}</span> : null}
            {s.as_of ? <span className="text-faint">jüngster Datenstand {sourceTime(s)}</span> : null}
            {s.attribution && s.attribution !== s.provider_name ? <span className="text-faint">({s.attribution})</span> : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

function orderSections(sections: AnalysisSection[], focus?: Focus): AnalysisSection[] {
  if (!focus) return sections;
  const first = sections.filter((s) => s.key === focus);
  return [...first, ...sections.filter((s) => s.key !== focus)];
}

function Compact({ a }: { a: NonNullable<MarketAnalysis["analysis"]> }) {
  const facts = (a.sections ?? []).flatMap((s) => s.facts.slice(0, 1)).slice(0, 5);
  return (
    <div className="space-y-3 text-sm">
      {a.thesis ? <p className="text-fg">{a.thesis}</p> : null}
      {facts.length ? <FactList facts={facts} /> : null}
      <div className="flex flex-wrap items-center gap-2 text-xs text-faint">
        <Badge tone="neutral">Regelbasiert · keine Prognose</Badge>
        <span>Stand {fmtDateTime(a.as_of)}</span>
      </div>
    </div>
  );
}

/**
 * Gesamtmarkt-Analyse: Bereiche (Aktien, ETFs, Zinsen, Konjunktur, Devisen, Krypto, Nachrichten),
 * jede Aussage mit sichtbarer Quelle und Datenstand. Regelbasiert, keine Prognose.
 * `focus` stellt einen Bereich nach vorn (z. B. „etf“ auf der ETF-Seite) und klappt ihn auf.
 */
export function MarketAnalysisPanel({ compact = false, focus, title = "Marktanalyse", className }: { compact?: boolean; focus?: Focus; title?: string; className?: string }) {
  const q = useMarketAnalysis();
  const body = (() => {
    if (q.isLoading) return <Loading rows={3} />;
    if (q.error) return <ErrorState error={q.error} retry={() => q.refetch()} />;
    if (isLicenseLocked(q.data)) return <LicenseLocked reason="Die Marktanalyse beruht auf Daten, deren öffentliche Anzeige nicht lizenziert ist." />;
    const a = q.data?.analysis;
    if (!a) return <Empty title="Noch keine Marktanalyse" hint={q.data?.reason} />;
    if (compact) return <Compact a={a} />;
    const sections = orderSections(a.sections ?? [], focus);
    const withData = sections.filter((s) => s.facts.length).map((s) => s.key);
    // Fokusbereich aufklappen; hat er (z. B. mangels Lizenz) keine Angaben, zusätzlich den ersten mit Daten
    const openKeys = new Set(focus ? [focus, ...(withData.includes(focus) ? [] : withData.slice(0, 1))] : withData.slice(0, 2));
    return (
      <div className="space-y-4 text-sm">
        {a.thesis ? (
          <p className="text-fg">
            <span className="font-medium">Kurzfassung: </span>
            {a.thesis}
          </p>
        ) : null}
        <div className="border-y border-line">
          {sections.map((s) => (
            <SectionBlock key={s.key} s={s} open={openKeys.has(s.key)} />
          ))}
        </div>
        <SourceIndex sources={a.sources ?? []} />
        <p className="text-xs text-faint">
          Regelbasierte Zusammenfassung veröffentlichter Daten – keine Anlageberatung, keine Prognose, kein Kaufangebot.
          Kursveränderungen beziehen sich auf den Schluss der vorherigen Handelssitzung.
        </p>
      </div>
    );
  })();
  if (compact) return body;
  const a = q.data?.analysis;
  return (
    <Panel
      title={title}
      className={className}
      actions={
        a ? (
          <span className="flex flex-wrap items-center gap-2 text-xs text-faint">
            <Badge tone="neutral">Regelbasiert · keine Prognose</Badge>
            <span>Stand {fmtDateTime(a.as_of)}</span>
          </span>
        ) : null
      }
    >
      {body}
    </Panel>
  );
}
