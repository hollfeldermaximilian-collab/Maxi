"use client";
/** Quellen-Check je Wert: bis zu drei seriöse, unabhängige Quellen zum Nachlesen – mit Seriositätseinordnung,
 * Hinweisen zum Hinterfragen und getrennt davon Firmenangaben und Meinungen (Blogs, Videos). */
import { CircleAlert, CircleCheck, CircleHelp, ExternalLink } from "lucide-react";

import { CredibilityBadge } from "@/components/ui/CredibilityBadge";
import { Panel } from "@/components/ui/Panel";
import { ErrorState, Loading } from "@/components/ui/States";
import { useApi } from "@/lib/api";
import { cn } from "@/lib/cn";
import { fmtDateTime } from "@/lib/format";
import { providerName } from "@/lib/providers";

export type SourceCheckItem = {
  id: number;
  title: string;
  url: string;
  source: string | null;
  via: string | null;
  media_type_label: string;
  kind: "unabhaengig" | "firma" | "meinung" | "unbekannt";
  language: string | null;
  published_at: string | null;
  received_at: string | null;
  credibility: { score: number | null; label: string; factors: string[] };
  named_in_title: boolean;
  confirmed_by: string[];
  questions?: string[];
};

export type SourceCheckResponse = {
  available: boolean;
  reason?: string;
  window_days?: number;
  verdict?: { level: "gut" | "teilweise" | "duenn" | "keine"; text: string; count: number };
  sources?: SourceCheckItem[];
  company?: SourceCheckItem[];
  opinion?: SourceCheckItem[];
  weaker?: SourceCheckItem[];
  counts?: Record<string, number>;
  price?: {
    provider: string | null;
    attribution: string | null;
    as_of: string | null;
    label: string | null;
    unofficial: boolean;
    delay_minutes: number | null;
    check_links: { label: string; url: string; note?: string }[];
  };
  method?: string[];
};

const VERDICT = {
  gut: { cls: "text-up", Icon: CircleCheck },
  teilweise: { cls: "text-fg", Icon: CircleCheck },
  duenn: { cls: "text-warn", Icon: CircleAlert },
  keine: { cls: "text-warn", Icon: CircleHelp },
} as const;

function Outlink({ href, children, className }: { href: string; children: React.ReactNode; className?: string }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer nofollow" className={cn("hover:underline", className)}>
      {children}
    </a>
  );
}

function Meta({ it }: { it: SourceCheckItem }) {
  const parts = [it.source ?? "Quelle unbekannt", it.media_type_label, it.published_at ? fmtDateTime(it.published_at) : "Zeit unbekannt"];
  if (it.via) parts.push(`über ${it.via}`);
  if (it.language && it.language !== "de") parts.push(it.language.toUpperCase());
  return <span className="text-xs text-muted">{parts.join(" · ")}</span>;
}

function MainSource({ it, n }: { it: SourceCheckItem; n: number }) {
  return (
    <li className="flex gap-3 border-t border-line py-3 first:border-t-0">
      <span
        className="num mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-accent-soft text-xs font-medium text-fg"
        aria-hidden
      >
        {n}
      </span>
      <div className="min-w-0 flex-1 space-y-1">
        <Outlink href={it.url} className="block text-sm font-medium text-fg">
          {it.title}
          <ExternalLink className="ml-1 inline size-3 text-faint" aria-label="(öffnet neuen Tab)" />
        </Outlink>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <Meta it={it} />
          <CredibilityBadge score={it.credibility.score} label={it.credibility.label} />
        </div>
        {it.confirmed_by.length ? <p className="text-xs text-up">Ebenfalls berichtet von: {it.confirmed_by.join(", ")}</p> : null}
        <details className="text-xs text-muted">
          <summary className="cursor-pointer select-none text-faint hover:text-fg">Seriosität hinterfragen</summary>
          <div className="mt-1.5 space-y-1.5 pl-1">
            {it.credibility.factors.length ? (
              <div>
                <span className="text-fg">Warum diese Einordnung:</span>
                <ul className="ml-4 list-disc">
                  {it.credibility.factors.map((f) => (
                    <li key={f}>{f}</li>
                  ))}
                </ul>
              </div>
            ) : null}
            {it.questions?.length ? (
              <div>
                <span className="text-fg">Worauf achten:</span>
                <ul className="ml-4 list-disc">
                  {it.questions.map((q) => (
                    <li key={q}>{q}</li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        </details>
      </div>
    </li>
  );
}

function SideList({ title, hint, items }: { title: string; hint: string; items: SourceCheckItem[] | undefined }) {
  if (!items?.length) return null;
  return (
    <div className="space-y-1.5">
      <h3 className="text-xs font-medium text-fg">
        {title} <span className="font-normal text-faint">– {hint}</span>
      </h3>
      <ul className="space-y-1.5">
        {items.map((it) => (
          <li key={it.id} className="text-xs">
            <Outlink href={it.url} className="text-fg">
              {it.title}
            </Outlink>
            <div className="flex flex-wrap items-center gap-x-3">
              <Meta it={it} />
              <CredibilityBadge score={it.credibility.score} label={it.credibility.label} />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function SourceCheck({ instrumentId }: { instrumentId: number }) {
  const q = useApi<SourceCheckResponse>(`/v1/instruments/${instrumentId}/quellen-check`, { refetchInterval: 300_000 });
  const d = q.data;
  return (
    <Panel id="quellen-check" title="Quellen-Check">
      {q.isLoading ? (
        <Loading rows={4} label="Quellen werden geprüft …" />
      ) : q.error ? (
        <ErrorState error={q.error} retry={() => q.refetch()} />
      ) : !d ? null : !d.available ? (
        <p className="text-sm text-muted">{d.reason ?? "Der Quellen-Check ist hier nicht verfügbar."}</p>
      ) : (
        <SourceCheckBody d={d} />
      )}
    </Panel>
  );
}

export function SourceCheckBody({ d }: { d: SourceCheckResponse }) {
  const v = d.verdict ?? { level: "keine" as const, text: "", count: 0 };
  const V = VERDICT[v.level];
  const price = d.price;
  return (
    <div className="space-y-4">
      <p className={cn("flex items-start gap-2 text-sm", V.cls)}>
        <V.Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
        <span>
          {v.text}{" "}
          <span className="num text-faint">
            ({v.count} von 3, letzte {d.window_days ?? 14} Tage)
          </span>
        </span>
      </p>
      {d.sources?.length ? (
        <ol aria-label="Seriöse, unabhängige Quellen">
          {d.sources.map((it, i) => (
            <MainSource key={it.id} it={it} n={i + 1} />
          ))}
        </ol>
      ) : (
        <p className="text-xs text-muted">
          Sobald Nachrichtenagenturen, Zeitungen oder Fachmedien über den Wert berichten, erscheinen sie hier – die Seite sucht laufend über
          Yahoo Finance, Wirtschaftsredaktionen und Nachrichtensender.
        </p>
      )}
      <div className="grid gap-4 md:grid-cols-2">
        <SideList title="Angaben des Unternehmens" hint="Pressemitteilungen, nicht unabhängig" items={d.company} />
        <SideList title="Meinungen, Blogs & Videos" hint="zählen nicht als Beleg" items={d.opinion} />
        <SideList title="Weitere Meldungen" hint="geringere oder unbekannte Seriosität" items={d.weaker} />
      </div>
      {price ? (
        <p className="text-xs text-muted">
          Kursquelle: <span className="text-fg">{providerName(price.provider) ?? "noch kein Kurs gespeichert"}</span>
          {price.unofficial && !(providerName(price.provider) ?? "").includes("inoffiziell") ? " (inoffiziell)" : ""}
          {price.delay_minutes ? `, ${price.delay_minutes} Min. verzögert` : ""}
          {price.as_of ? ` · Stand ${fmtDateTime(price.as_of)}` : ""}
          {price.check_links.map((l) => (
            <span key={l.url}>
              {" · "}
              <Outlink href={l.url} className="text-fg underline">
                {l.label}
              </Outlink>
              {l.note ? <span className="text-faint"> ({l.note})</span> : null}
            </span>
          ))}
        </p>
      ) : null}
      {d.method?.length ? (
        <details className="text-xs text-muted">
          <summary className="cursor-pointer select-none text-faint hover:text-fg">So wird geprüft</summary>
          <ul className="ml-4 mt-1.5 list-disc space-y-0.5">
            {d.method.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}
