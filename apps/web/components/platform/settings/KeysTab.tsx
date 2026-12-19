"use client";
/**
 * Datenquellen & Schlüssel: Anbieter an/aus, API-Schlüssel setzen/entfernen.
 * Schlüsselwerte werden nie angezeigt – nur Status (gesetzt, Herkunft, letzte Zeichen).
 */
import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";

import { Badge, Button, ErrorState, Input, Loading, Panel, Toggle } from "@/components/ui";
import { api, useApi } from "@/lib/api";
import type { SecretStatus } from "@/lib/types/platform";

import { useCanAdmin, useSetting, validationText } from "../hooks";
import { AdminOnlyNote } from "./fields";

const PROVIDERS: Record<string, { label: string; text: string }> = {
  finnhub: { label: "Finnhub", text: "Kurse, Unternehmensdaten, Nachrichten" },
  alphavantage: { label: "Alpha Vantage", text: "Kurse und Zeitreihen" },
  twelvedata: { label: "Twelve Data", text: "Kurse und Zeitreihen" },
  fmp: { label: "Financial Modeling Prep", text: "Fundamentaldaten" },
  polygon: { label: "Polygon", text: "Kurse und Zeitreihen (US)" },
  coingecko: { label: "CoinGecko", text: "Kryptowerte" },
  fred: { label: "FRED", text: "US-Makrodaten" },
  ecb: { label: "EZB", text: "Zinsen, Wechselkurse (ohne Schlüssel)" },
  bundesbank: { label: "Bundesbank", text: "Makro- und Zinsdaten (ohne Schlüssel)" },
  sec: { label: "SEC EDGAR", text: "US-Pflichtmeldungen (Kontakt-Kennung nötig)" },
  rss: { label: "RSS-Nachrichten", text: "Nachrichtenfeeds (ohne Schlüssel)" },
  youtube: { label: "YouTube", text: "Video-Metadaten (siehe „Quellen & Seriosität“)" },
  podcasts: { label: "Podcasts/Blogs", text: "RSS-Feeds (siehe „Quellen & Seriosität“)" },
  reddit: { label: "Reddit", text: "Optional, eigene Zugangsdaten nötig" },
  yahoo_public: { label: "Yahoo (inoffiziell)", text: "Inoffizielle Schnittstelle – nur auf eigenes Risiko, standardmäßig aus" },
};

const SECRETS: Record<string, string> = {
  ANTHROPIC_API_KEY: "KI-Analysen und Assistent",
  FINNHUB_API_KEY: "Finnhub",
  ALPHAVANTAGE_API_KEY: "Alpha Vantage",
  TWELVEDATA_API_KEY: "Twelve Data",
  FMP_API_KEY: "Financial Modeling Prep",
  POLYGON_API_KEY: "Polygon",
  FRED_API_KEY: "FRED",
  COINGECKO_API_KEY: "CoinGecko (optional)",
  YOUTUBE_API_KEY: "YouTube Data API v3 (Google Cloud Console)",
  REDDIT_CLIENT_ID: "Reddit-App: Client-ID",
  REDDIT_CLIENT_SECRET: "Reddit-App: Secret",
  SEC_USER_AGENT: "SEC EDGAR: Kontakt-Kennung (Name und E-Mail), kein Geheimnis",
  SMTP_PASSWORD: "E-Mail-Versand (SMTP)",
  VAPID_PRIVATE_KEY: "Web-Push (VAPID, privater Schlüssel)",
};

function ProvidersPanel() {
  const canAdmin = useCanAdmin();
  const p = useSetting<Record<string, boolean>>("providers");
  if (p.query.isPending) return <Panel title="Anbieter"><Loading rows={4} /></Panel>;
  if (p.query.isError) return <Panel title="Anbieter"><ErrorState error={p.query.error} retry={() => void p.query.refetch()} /></Panel>;
  const d = p.draft ?? {};
  return (
    <Panel
      title="Anbieter"
      actions={
        <Link href="/admin" className="text-xs text-accent hover:underline">
          Nutzung, Quoten und Fehler im Admin-Bereich
        </Link>
      }
    >
      <div className="flex max-w-2xl flex-col gap-3 pb-4">
        {!canAdmin ? <AdminOnlyNote /> : null}
        <p className="text-xs text-faint">Ein Anbieter arbeitet nur, wenn er aktiv ist und – falls nötig – ein Schlüssel hinterlegt ist.</p>
        {Object.keys(d)
          .sort((a, b) => (PROVIDERS[a]?.label ?? a).localeCompare(PROVIDERS[b]?.label ?? b, "de"))
          .map((name) => (
            <Toggle
              key={name}
              checked={Boolean(d[name])}
              disabled={!canAdmin || p.saving}
              label={PROVIDERS[name]?.label ?? name}
              description={PROVIDERS[name]?.text}
              onChange={(v) => {
                p.setDraft({ ...d, [name]: v });
                void p.save({ [name]: v });
              }}
            />
          ))}
        {p.error ? <p role="alert" className="text-sm text-down">{p.error}</p> : null}
      </div>
    </Panel>
  );
}

function SecretRow({ s, canAdmin, onChanged }: { s: SecretStatus; canAdmin: boolean; onChanged: () => void }) {
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (v: string | null) => {
    setBusy(true);
    setError(null);
    try {
      await api(`/v1/settings/secrets/${s.name}`, { method: "PUT", body: { value: v } });
      setValue("");
      onChanged();
    } catch (e) {
      setError(validationText(e));
    } finally {
      setBusy(false);
    }
  };
  const isSecret = s.name !== "SEC_USER_AGENT";
  return (
    <li className="flex flex-col gap-2 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="font-mono text-xs">{s.name}</p>
          <p className="text-xs text-muted">{SECRETS[s.name] ?? ""}</p>
        </div>
        <div className="flex items-center gap-2">
          {s.set ? (
            <Badge tone="positive">
              gesetzt{s.origin === "umgebung" ? " (Umgebung)" : ""}
              {s.hint ? ` ${s.hint}` : ""}
            </Badge>
          ) : (
            <Badge tone="neutral">nicht gesetzt</Badge>
          )}
        </div>
      </div>
      {canAdmin ? (
        <form
          className="flex max-w-xl gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (value.trim()) void submit(value.trim());
          }}
        >
          <Input
            aria-label={`${s.name} neu setzen`}
            type={isSecret ? "password" : "text"}
            autoComplete="off"
            spellCheck={false}
            placeholder={s.set ? "Neuen Wert eingeben, um zu ersetzen" : "Wert eingeben"}
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
          <Button type="submit" variant="secondary" loading={busy} disabled={!value.trim()}>
            Speichern
          </Button>
          {s.set && s.origin === "oberflaeche" ? (
            <Button type="button" variant="ghost" disabled={busy} onClick={() => void submit(null)}>
              Entfernen
            </Button>
          ) : null}
        </form>
      ) : null}
      {s.set && s.origin === "umgebung" ? (
        <p className="text-xs text-faint">Aus der Server-Umgebung (.env). Ein hier gespeicherter Wert hat Vorrang; entfernen nur in der Umgebung.</p>
      ) : null}
      {error ? <p role="alert" className="text-xs text-down">{error}</p> : null}
    </li>
  );
}

function SecretsPanel() {
  const canAdmin = useCanAdmin();
  const qc = useQueryClient();
  const q = useApi<{ items: SecretStatus[] }>("/v1/settings/secrets");
  return (
    <Panel title="API-Schlüssel">
      <div className="max-w-3xl pb-4">
        <p className="text-xs text-faint">
          Schlüssel werden verschlüsselt auf dem Server gespeichert und nie an den Browser zurückgegeben. Angezeigt wird nur,
          ob ein Schlüssel gesetzt ist.
        </p>
        {!canAdmin ? <AdminOnlyNote /> : null}
        {q.isPending ? (
          <Loading rows={5} />
        ) : q.isError ? (
          <ErrorState error={q.error} retry={() => void q.refetch()} />
        ) : (
          <ul className="divide-y divide-line">
            {q.data.items.map((s) => (
              <SecretRow
                key={s.name}
                s={s}
                canAdmin={canAdmin}
                onChanged={() => void qc.invalidateQueries({ predicate: (x) => x.queryKey[0] === "/v1/settings/secrets" })}
              />
            ))}
          </ul>
        )}
      </div>
    </Panel>
  );
}

export function KeysTab() {
  return (
    <div className="flex flex-col gap-6">
      <ProvidersPanel />
      <SecretsPanel />
    </div>
  );
}
