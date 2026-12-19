"use client";
import { AlertTriangle, Bot, ChevronDown, ChevronUp, ExternalLink, Lock, Scale } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { CredibilityBadge, credibilityLabelFor } from "@/components/ui/CredibilityBadge";
import { Disclaimer } from "@/components/ui/Disclaimer";
import { InstrumentLink } from "@/components/ui/InstrumentLink";
import { KeyValue } from "@/components/ui/KeyValue";
import { credibilitySummary, SourceList, type Source } from "@/components/ui/SourceList";
import { fmtDateTime, fmtNumber, fmtPct, fmtPrice } from "@/lib/format";
import { useSourcePrefs } from "@/lib/prefs";
import { FACT_KIND_LABEL, type AnalysisDetail as Detail, type AnalysisSummary, type Evidence } from "@/lib/types/ai";

const KIND_TONE: Record<string, BadgeTone> = { fakt: "neutral", geruecht: "warning", meinung: "info", prognose: "info" };

const FLAG_LABEL: Record<string, { label: string; tone: BadgeTone }> = {
  injektionsverdacht: { label: "Manipulationsverdacht", tone: "negative" },
  geringe_serioesitaet: { label: "geringe Seriosität – nur Meinung", tone: "warning" },
  meinungsquelle: { label: "Meinungsquelle (Social/Video/Forum)", tone: "warning" },
};

export function ModeBadge({ mode }: { mode: string }) {
  return mode === "ki" ? (
    <Badge tone="info" icon={<Bot className="size-3" aria-hidden />} title="Text vom Sprachmodell interpretiert; Zahlen aus Quellen">
      KI-Interpretation
    </Badge>
  ) : (
    <Badge tone="neutral" icon={<Scale className="size-3" aria-hidden />} title="Deterministisch aus Regeln erzeugt – ohne Sprachmodell">
      regelbasiert
    </Badge>
  );
}

export function StatusBadge({ a }: { a: Pick<AnalysisSummary, "status" | "blocked_reason"> }) {
  if (a.status !== "blockiert") return null;
  return (
    <Badge tone="negative" icon={<Lock className="size-3" aria-hidden />} title={a.blocked_reason ?? undefined}>
      gesperrt
    </Badge>
  );
}

export function StanceText({ stance }: { stance: string | null }) {
  if (!stance) return null;
  const cls = stance === "positiv" ? "text-up" : stance === "negativ" ? "text-down" : "text-muted";
  return <span className={cls}>{stance}</span>;
}

function pct01(v: number | null | undefined): string {
  return v === null || v === undefined ? "–" : fmtPct(v * 100, 0, false);
}

function evidenceSource(e: Evidence): Source {
  const label = [e.source, e.title && e.kind === "news" ? `„${e.title}“` : null].filter(Boolean).join(": ");
  return {
    label: label || e.ref || `Beleg ${e.id}`,
    url: e.url,
    as_of: e.as_of,
    kind: null,
    credibility: e.credibility ?? null,
    credibility_label: e.credibility_label ?? null,
  };
}

function List({ items, empty }: { items: string[]; empty?: string }) {
  if (!items.length) return empty ? <p className="text-sm text-faint">{empty}</p> : null;
  return (
    <ul className="list-disc space-y-1 pl-5 text-sm text-fg">
      {items.map((x, i) => (
        <li key={i}>{x}</li>
      ))}
    </ul>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border-t border-line pt-3">
      <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-muted">{title}</h3>
      {children}
    </section>
  );
}

/** Vollständige Analyse: These, Fakten mit Belegen, Annahmen, Szenarien, Risiken, Konflikte … */
export function AnalysisDetailView({ a, compact = false }: { a: Detail; compact?: boolean }) {
  const { showSources } = useSourcePrefs();
  const [revealed, setRevealed] = useState(false);
  const sourcesVisible = showSources || revealed;
  const evById = new Map(a.evidence.map((e) => [e.id, e]));
  const sources = a.evidence.map(evidenceSource);
  const summary = credibilitySummary(sources);
  const keyPoints = (a.data?.key_points as { text: string; fact_ids: string[] }[] | undefined) ?? [];
  const devils = (a.data?.devils_advocate as (string | { text: string })[] | undefined) ?? [];
  const blockedLlm = a.blocked_llm_analysis_id;
  const notice = a.data?.manipulation_notice as string | undefined;

  return (
    <article className="space-y-4" aria-label={`${a.component_label} vom ${fmtDateTime(a.as_of)}`}>
      <header className="space-y-2">
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
          <ModeBadge mode={a.mode} />
          <StatusBadge a={a} />
          <span>{a.component_label}</span>
          {a.instrument ? (
            <InstrumentLink id={a.instrument.id} ticker={a.instrument.ticker} name={a.instrument.name} />
          ) : a.scope === "market" ? (
            <span>Gesamtmarkt</span>
          ) : null}
          <span className="num">Stand {fmtDateTime(a.as_of)}</span>
          {a.horizon ? <span>Horizont {a.horizon}</span> : null}
          {a.stance ? (
            <span>
              Tendenz <StanceText stance={a.stance} />
            </span>
          ) : null}
        </div>
        {a.status === "blockiert" ? (
          <p className="flex items-start gap-2 border-l-2 border-down pl-3 text-sm text-down" role="alert">
            <Lock className="mt-0.5 size-4 shrink-0" aria-hidden />
            Veröffentlichung gesperrt: {a.blocked_reason}
          </p>
        ) : null}
        <p className="max-w-prose whitespace-pre-line text-sm leading-relaxed text-fg">{a.thesis}</p>
        {keyPoints.length ? (
          <ul className="list-disc space-y-1 pl-5 text-sm text-fg">
            {keyPoints.map((k, i) => (
              <li key={i}>
                {k.text} {k.fact_ids?.length ? <span className="text-xs text-faint">[{k.fact_ids.join(", ")}]</span> : null}
              </li>
            ))}
          </ul>
        ) : null}
        {notice ? <p className="text-xs text-warn">Hinweis des Modells: {notice}</p> : null}
        {blockedLlm ? (
          <p className="text-xs text-muted">
            Die KI-Interpretation wurde von der Veröffentlichungssperre zurückgehalten; angezeigt wird die regelbasierte Fassung.{" "}
            <Link href={`/ki-analysen?id=${blockedLlm}`} className="text-accent hover:underline">
              Gesperrte Fassung ansehen
            </Link>
          </p>
        ) : null}
      </header>

      {a.conflicts.length ? (
        <Section title="Widersprüche (nicht gemittelt)">
          <ul className="space-y-1.5 text-sm">
            {a.conflicts.map((c, i) => (
              <li key={i} className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warn" aria-hidden />
                <span>
                  {c.type === "quellen" ? <Badge tone="warning" className="mr-1">Quellen</Badge> : null}
                  {c.text}
                </span>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      <Section title={`Fakten (${a.facts.length})`}>
        {a.facts.length ? (
          <ol className="space-y-2 text-sm">
            {a.facts.map((f) => (
              <li key={f.id} className="flex flex-col gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="num text-xs text-faint">[{f.id}]</span>
                  <Badge tone={KIND_TONE[f.kind] ?? "neutral"}>{FACT_KIND_LABEL[f.kind] ?? f.kind}</Badge>
                  {f.flags.map((fl) =>
                    FLAG_LABEL[fl] ? (
                      <Badge key={fl} tone={FLAG_LABEL[fl].tone}>
                        {FLAG_LABEL[fl].label}
                      </Badge>
                    ) : null,
                  )}
                  {f.credibility !== null && f.credibility !== undefined ? (
                    <CredibilityBadge score={f.credibility} label={credibilityLabelFor(f.credibility)} />
                  ) : null}
                </div>
                <p className={f.flags.includes("injektionsverdacht") ? "text-muted line-through decoration-down/40" : "text-fg"}>{f.text}</p>
                {sourcesVisible ? (
                  <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted">
                    {f.evidence_ids.map((id) => {
                      const e = evById.get(id);
                      if (!e) return <span key={id}>Beleg #{id} nicht abrufbar</span>;
                      return (
                        <span key={id} className="inline-flex items-center gap-1">
                          Beleg: {e.source}
                          {e.as_of ? <span className="num">({fmtDateTime(e.as_of)})</span> : null}
                          {e.url ? (
                            <a href={e.url} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center text-accent hover:underline">
                              <ExternalLink className="size-3" aria-hidden />
                              <span className="sr-only">Quelle öffnen</span>
                            </a>
                          ) : null}
                        </span>
                      );
                    })}
                  </div>
                ) : null}
              </li>
            ))}
          </ol>
        ) : (
          <p className="text-sm text-faint">Keine belegten Fakten – es wird nichts geschätzt.</p>
        )}
        <div className="mt-3">
          {sourcesVisible ? (
            <SourceList sources={sources} title="Quellen" forceVisible />
          ) : (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <button
                type="button"
                className="inline-flex items-center gap-1 text-xs text-muted hover:text-fg"
                onClick={() => setRevealed(true)}
                aria-expanded={false}
              >
                <ChevronDown className="size-3.5" aria-hidden /> Quellen ({sources.length}) anzeigen
              </button>
              {summary.map((s) => (
                <span key={s.label} className="inline-flex items-center gap-0.5">
                  <CredibilityBadge score={null} label={s.label} />
                  {s.count > 1 ? <span className="num text-xs text-faint">×{s.count}</span> : null}
                </span>
              ))}
            </div>
          )}
          {revealed && !showSources ? (
            <button type="button" className="mt-1 inline-flex items-center gap-1 text-xs text-muted hover:text-fg" onClick={() => setRevealed(false)}>
              <ChevronUp className="size-3.5" aria-hidden /> Quellen ausblenden
            </button>
          ) : null}
        </div>
      </Section>

      {!compact && a.scenarios.length ? (
        <Section title="Szenarien">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted">
                <tr>
                  <th className="py-1 pr-3 font-normal">Szenario</th>
                  <th className="py-1 pr-3 font-normal">Rendite-Spanne</th>
                  <th className="py-1 pr-3 font-normal">Kursspanne</th>
                  <th className="py-1 pr-3 font-normal">Wahrscheinlichkeit</th>
                  <th className="py-1 font-normal">Annahmen</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {a.scenarios.map((s) => (
                  <tr key={s.name} className="align-top">
                    <td className="py-1.5 pr-3 font-medium">
                      {s.name} <span className="text-xs text-faint">({s.horizon})</span>
                    </td>
                    <td className="num py-1.5 pr-3">
                      {s.return_band_pct ? `${fmtPct(s.return_band_pct[0], 1)} … ${fmtPct(s.return_band_pct[1], 1)}` : "–"}
                    </td>
                    <td className="num py-1.5 pr-3">
                      {s.price_range ? `${fmtPrice(s.price_range[0])} … ${fmtPrice(s.price_range[1])}` : "–"}
                    </td>
                    <td className="py-1.5 pr-3 text-xs text-muted">
                      {s.probability === null ? (s.probability_note ?? "nicht angegeben") : fmtPct(s.probability * 100, 0, false)}
                    </td>
                    <td className="py-1.5 text-xs text-muted">{s.assumptions.join(" · ") || "–"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {a.scenarios[0]?.method ? <p className="mt-1 text-xs text-faint">Methode: {a.scenarios[0].method}</p> : null}
        </Section>
      ) : null}

      <div className="grid gap-4 md:grid-cols-2">
        <Section title="Risiken">
          <List items={a.risks} empty="Keine Risiken aus den Daten abgeleitet." />
        </Section>
        <Section title="Invalidierung">
          <List items={a.invalidation} empty="Keine Invalidierungsbedingung." />
        </Section>
        {!compact ? (
          <Section title="Annahmen">
            <List items={a.assumptions} empty="Keine." />
          </Section>
        ) : null}
        <Section title="Fehlende Daten">
          <List items={a.missing_data} empty="Keine Lücken erkannt." />
        </Section>
      </div>

      {!compact && devils.length ? (
        <Section title="Advocatus Diaboli – Gegenargumente">
          <List items={devils.map((d) => (typeof d === "string" ? d : d.text))} />
        </Section>
      ) : null}

      {!compact && a.components.length ? (
        <Section title="Teilanalysen">
          <ul className="grid gap-1 text-sm sm:grid-cols-2">
            {a.components.map((c) => (
              <li key={c.component} className="flex items-center justify-between gap-2">
                {c.analysis_id ? (
                  <Link href={`/ki-analysen?id=${c.analysis_id}`} className="text-fg hover:underline">
                    {c.label ?? c.component}
                  </Link>
                ) : (
                  <span>{c.label ?? c.component}</span>
                )}
                <span className="text-xs text-muted">
                  <StanceText stance={c.stance ?? null} /> · Abdeckung {pct01(c.coverage)}
                </span>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      <Section title="Qualität und Herkunft">
        <KeyValue
          columns={compact ? 2 : 3}
          items={[
            { label: "Konfidenz", value: pct01(a.confidence), hint: "Abdeckung × Übereinstimmung der Signale" },
            { label: "Datenabdeckung", value: pct01(a.coverage) },
            { label: "Modell", value: a.model_version ?? "–" },
            { label: "Prompt-Version", value: a.prompt_version ?? "–" },
            { label: "Kosten", value: a.cost_usd ? `${fmtNumber(a.cost_usd, 4)} $` : "keine" },
            { label: "Score-Version", value: a.score_version ?? "–" },
          ]}
        />
      </Section>
      <Disclaimer kind="analyse" />
    </article>
  );
}
