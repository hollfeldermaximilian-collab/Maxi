"use client";
/**
 * Eine Nachrichtenzeile. Seriosität, Informationsart, Zeit und Relevanz sind immer sichtbar;
 * Quelle, Link und Autor nur bei `showSources` oder nach „Quellen anzeigen“ je Eintrag (CONTRACTS §10).
 */
import { AlertTriangle, ChevronDown, ChevronUp, Layers } from "lucide-react";
import { useState } from "react";

import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { CredibilityBadge } from "@/components/ui/CredibilityBadge";
import { InstrumentLink } from "@/components/ui/InstrumentLink";
import { SourceList, type Source } from "@/components/ui/SourceList";
import { fmtDateTime, fmtNumber, fmtRelative } from "@/lib/format";
import type { InfoType, NewsItem } from "@/lib/types/news";

export const INFO_TYPE_META: Record<InfoType, { label: string; tone: BadgeTone }> = {
  bestaetigt: { label: "Meldung", tone: "neutral" },
  geruecht: { label: "Gerücht", tone: "warning" },
  meinung: { label: "Meinung", tone: "info" },
  prognose: { label: "Prognose", tone: "info" },
};

export function sentimentText(v: number | null | undefined): { text: string; cls: string } {
  if (v === null || v === undefined || !Number.isFinite(v)) return { text: "Stimmung –", cls: "text-faint" };
  if (v > 0.15) return { text: `Stimmung positiv ${fmtNumber(v, 2)}`, cls: "text-up" };
  if (v < -0.15) return { text: `Stimmung negativ ${fmtNumber(v, 2)}`, cls: "text-down" };
  return { text: `Stimmung neutral ${fmtNumber(v, 2)}`, cls: "text-muted" };
}

export function newsSources(n: NewsItem): Source[] {
  const label = [n.source ?? n.provider ?? "Unbekannte Quelle", n.author && n.author !== n.source ? n.author : null]
    .filter(Boolean)
    .join(" · ");
  return [
    {
      label,
      url: n.url,
      as_of: n.published_at ?? n.received_at,
      kind: n.info_type,
      credibility: n.credibility?.score ?? null,
      credibility_label: n.credibility?.label ?? null,
    },
  ];
}

const FACTOR_LABELS: Record<string, string> = {
  neuigkeit: "Neuigkeit",
  exposition: "Betroffenheit (Watchlist/Portfolio)",
  glaubwuerdigkeit: "Seriosität",
  ereignisgroesse: "Ereignisgröße",
};

function numOrNull(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

function Pct({ v }: { v: number | null | undefined }) {
  if (v === null || v === undefined) return <span className="text-faint">–</span>;
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="h-1.5 w-16 overflow-hidden rounded-full bg-surface-2" aria-hidden>
        <span className="block h-full bg-accent" style={{ width: `${Math.round(Math.max(0, Math.min(1, v)) * 100)}%` }} />
      </span>
      <span className="num">{Math.round(v * 100)} %</span>
    </span>
  );
}

/** Öffentliche Zeile: Titel, Quelle, Zeit und Link – Zusammenfassungen und Bewertungen nur für den Eigentümer. */
function PublicNewsRow({ n, showInstruments }: { n: NewsItem; showInstruments: boolean }) {
  const when = n.published_at ?? n.received_at;
  return (
    <article className="py-2.5" aria-labelledby={`news-${n.id}-t`}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
        <time dateTime={when ?? undefined} title={fmtDateTime(when)} className="num">
          {fmtRelative(when)}
        </time>
        {n.source ? <span>{n.source}</span> : null}
        {n.media_type ? <Badge>{n.media_type_label}</Badge> : null}
      </div>
      <h3 id={`news-${n.id}-t`} className="mt-1 text-sm font-medium text-fg">
        <a href={n.url} target="_blank" rel="noopener noreferrer nofollow" className="hover:underline">
          {n.title}
        </a>
      </h3>
      {showInstruments && n.instruments?.length ? (
        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
          {n.instruments.slice(0, 5).map((i) => (
            <InstrumentLink key={i.id} id={i.id} ticker={i.ticker} name={null} />
          ))}
        </div>
      ) : null}
    </article>
  );
}

export function NewsItemRow({ n, dense = false, showInstruments = true }: { n: NewsItem; dense?: boolean; showInstruments?: boolean }) {
  const [open, setOpen] = useState(false);
  if (n.restricted) return <PublicNewsRow n={n} showInstruments={showInstruments} />;
  const info = n.info_type ? INFO_TYPE_META[n.info_type] : null;
  const s = sentimentText(n.sentiment);
  const when = n.published_at ?? n.received_at;
  return (
    <article className="py-2.5" aria-labelledby={`news-${n.id}-t`}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
        <time dateTime={when ?? undefined} title={fmtDateTime(when)} className="num">
          {fmtRelative(when)}
        </time>
        {!n.time_known ? <span className="text-faint">(Eingang; Veröffentlichungszeit unbekannt)</span> : null}
        <CredibilityBadge score={n.credibility?.score ?? null} label={n.credibility?.label} />
        {info ? <Badge tone={info.tone}>{info.label}</Badge> : null}
        {n.media_type ? <Badge>{n.media_type_label}</Badge> : null}
        {n.cluster_size && n.cluster_size > 1 ? (
          <Badge icon={<Layers />} title="Weitere Meldungen zum selben Ereignis">
            {n.cluster_size} Meldungen
          </Badge>
        ) : null}
        {n.flags?.injection_verdacht ? (
          <Badge tone="warning" icon={<AlertTriangle />} title="Text enthält Anweisungen – nur als Text behandelt">
            Eingebettete Anweisungen
          </Badge>
        ) : null}
        {n.credibility && !n.credibility.signal_eligible ? (
          <span className="text-faint" title="Unter der Mindestseriosität: fließt nicht in Scores, Alarme oder Ideen ein">
            nicht signalfähig
          </span>
        ) : null}
      </div>
      <h3 id={`news-${n.id}-t`} className={dense ? "mt-1 text-sm text-fg" : "mt-1 text-sm font-medium text-fg"}>
        {n.title}
      </h3>
      {!dense && (n.ai_summary || n.summary) ? (
        <p className="mt-1 line-clamp-3 max-w-3xl text-sm text-muted">
          {n.ai_summary ? (
            <>
              {n.ai_summary} <span className="text-xs text-faint">(KI-Zusammenfassung aus dem Quelltext)</span>
            </>
          ) : (
            n.summary
          )}
        </p>
      ) : null}
      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
        {showInstruments
          ? n.instruments.slice(0, 5).map((i) => <InstrumentLink key={i.id} id={i.id} ticker={i.ticker} name={dense ? null : i.name} />)
          : null}
        <span className={s.cls}>{s.text}</span>
        <span className="text-muted">
          Relevanz <span className="num text-fg">{n.relevance !== null ? Math.round(n.relevance * 100) : "–"}</span>
        </span>
        {n.topics.slice(0, 3).map((t) => (
          <span key={t} className="text-faint">
            #{t}
          </span>
        ))}
        {!dense ? (
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
            className="inline-flex items-center gap-1 text-muted hover:text-fg"
          >
            {open ? <ChevronUp className="size-3.5" aria-hidden /> : <ChevronDown className="size-3.5" aria-hidden />}
            Einordnung
          </button>
        ) : null}
      </div>
      <div className="mt-1.5">
        <SourceList sources={newsSources(n)} />
      </div>
      {open ? (
        <div className="mt-2 grid gap-3 rounded-md border border-line p-3 text-xs sm:grid-cols-2">
          <div>
            <h4 className="mb-1 font-medium text-fg">Relevanz</h4>
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
              {Object.entries(FACTOR_LABELS).map(([k, label]) => (
                <div key={k} className="contents">
                  <dt className="text-muted">{label}</dt>
                  <dd>
                    <Pct v={numOrNull((n.relevance_factors as unknown as Record<string, unknown>)[k])} />
                  </dd>
                </div>
              ))}
            </dl>
            {n.relevance_factors.ereignisbegriffe?.length ? (
              <p className="mt-1 text-faint">Ereignis: {n.relevance_factors.ereignisbegriffe.join(", ")}</p>
            ) : null}
            {n.impact ? <p className="mt-2 text-muted">{n.impact}</p> : null}
            <p className="mt-2 text-faint">
              Analyse: {n.analysis_kind === "modell" ? "KI-gestützt (geprüft)" : n.analysis_kind === "regel" ? "regelbasiert" : "ausstehend"}
            </p>
          </div>
          <div>
            <h4 className="mb-1 font-medium text-fg">Seriosität</h4>
            <ul className="space-y-0.5">
              {(n.credibility?.factors ?? []).map((f, i) => (
                <li key={`${f.name}-${i}`} className="flex gap-2">
                  <span className={`num w-10 shrink-0 text-right ${f.effect && f.effect > 0 ? "text-up" : f.effect && f.effect < 0 ? "text-down" : "text-muted"}`}>
                    {f.effect === null || f.effect === undefined ? "" : f.effect > 0 ? `+${f.effect}` : f.effect}
                  </span>
                  <span className="text-muted">{f.text}</span>
                </li>
              ))}
            </ul>
            {n.credibility?.cluster_confirmed ? <p className="mt-1 text-up">Durch seriöse Quelle im selben Ereignis bestätigt.</p> : null}
            <p className="mt-2 text-faint">Seriosität ist eine Einordnung, kein Wahrheitsurteil.</p>
          </div>
        </div>
      ) : null}
    </article>
  );
}
