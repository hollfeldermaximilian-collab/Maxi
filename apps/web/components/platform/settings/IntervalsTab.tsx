"use client";
/** Aktualisierungsintervalle (Sekunden) – an API-Limits und Lizenzen anpassbar. */
import { ErrorState, Field, Loading, Panel } from "@/components/ui";

import { useCanAdmin, useSetting } from "../hooks";
import { AdminOnlyNote, NumberInput, SaveBar } from "./fields";

const LABELS: Record<string, string> = {
  quotes_core: "Kurse: Indizes, Devisen, Rohstoffe, Watchlist und Portfolio",
  quotes_universe: "Kurse: übriges Aktienuniversum",
  crypto: "Kryptowerte",
  news: "Nachrichten abrufen",
  news_analysis: "Nachrichten auswerten (KI)",
  intraday_bars: "Intraday-Kerzen",
  daily_bars: "Tageskerzen",
  technical: "Technische Indikatoren",
  market_analysis: "Marktanalyse",
  scores: "Scores und Ranglisten",
  fundamentals: "Fundamentaldaten (je Durchlauf ein Teil)",
  macro: "Makrodaten",
  calendar: "Kalender",
  alerts: "Alarmprüfung",
  tracking: "Prognose-Nachverfolgung",
};

function human(sec: number): string {
  if (!Number.isFinite(sec)) return "";
  if (sec < 120) return `${sec} s`;
  if (sec < 7200) return `${Math.round(sec / 60)} min`;
  if (sec < 172800) return `${(sec / 3600).toLocaleString("de-DE", { maximumFractionDigits: 1 })} h`;
  return `${(sec / 86400).toLocaleString("de-DE", { maximumFractionDigits: 1 })} Tage`;
}

export function IntervalsTab() {
  const canAdmin = useCanAdmin();
  const s = useSetting<Record<string, number>>("intervals");
  if (s.query.isPending) return <Loading rows={6} />;
  if (s.query.isError) return <ErrorState error={s.query.error} retry={() => void s.query.refetch()} />;
  const d = s.draft ?? {};
  const keys = Object.keys(d).sort((a, b) => (LABELS[a] ? 0 : 1) - (LABELS[b] ? 0 : 1) || Object.keys(LABELS).indexOf(a) - Object.keys(LABELS).indexOf(b));
  const invalid = keys.filter((k) => !Number.isInteger(d[k]) || d[k] < 5 || d[k] > 604800);
  return (
    <Panel title="Aktualisierungsintervalle">
      <div className="flex max-w-3xl flex-col gap-4 pb-4">
        <p className="text-sm text-muted">
          Kürzere Intervalle verbrauchen mehr API-Kontingent. Die tatsächliche Aktualität hängt zusätzlich von Lizenz und
          Verzögerung des jeweiligen Anbieters ab. Erlaubt: 5 Sekunden bis 7 Tage.
        </p>
        {!canAdmin ? <AdminOnlyNote /> : null}
        <div className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
          {keys.map((k) => (
            <Field
              key={k}
              label={LABELS[k] ?? k}
              htmlFor={`iv-${k}`}
              error={invalid.includes(k) ? "Ganze Sekunden zwischen 5 und 604800" : undefined}
              hint={`≈ ${human(d[k])}`}
            >
              <NumberInput
                id={`iv-${k}`}
                value={d[k]}
                min={5}
                max={604800}
                step={1}
                unit="Sekunden"
                disabled={!canAdmin}
                onChange={(v) => s.setDraft({ ...d, [k]: Math.round(v) })}
              />
            </Field>
          ))}
        </div>
        <SaveBar
          onSave={() => void s.save(d)}
          onReset={() => void s.reset()}
          saving={s.saving}
          error={s.error}
          savedAt={s.savedAt}
          disabled={!canAdmin || invalid.length > 0}
        />
      </div>
    </Panel>
  );
}
