"use client";
/**
 * Quellen & Seriosität (CONTRACTS §10): Quellenanzeige auf Wunsch, Mindestseriosität, zusätzliche Quellen
 * (YouTube, Podcasts/Blogs, Reddit) und Seriositätsschwellen.
 */
import { Plus, Trash2 } from "lucide-react";
import { useState } from "react";

import { Badge, Button, CredibilityBadge, ErrorState, Field, Input, Loading, Panel, Select, Toggle } from "@/components/ui";
import { useApi } from "@/lib/api";
import { useSourcePrefs } from "@/lib/prefs";
import type { CredibilitySettings, PodcastFeed, SecretStatus, SocialSources, YoutubeChannel } from "@/lib/types/platform";

import { useCanAdmin, useSetting } from "../hooks";
import { AdminOnlyNote, NumberInput, SaveBar, StringListEditor } from "./fields";

const LANGS = [
  { value: "de", label: "Deutsch" },
  { value: "en", label: "Englisch" },
  { value: "fr", label: "Französisch" },
  { value: "es", label: "Spanisch" },
  { value: "it", label: "Italienisch" },
];

function KeyState({ items, name }: { items: SecretStatus[] | undefined; name: string }) {
  const s = items?.find((x) => x.name === name);
  if (!s) return null;
  return s.set ? (
    <Badge tone="positive">{name} hinterlegt</Badge>
  ) : (
    <Badge tone="warning">{name} fehlt</Badge>
  );
}

// --------------------------------------------------------------------------- Anzeige (Benutzerpräferenz)
function DisplayPanel() {
  const { showSources, setShowSources, minCredibility, setMinCredibility } = useSourcePrefs();
  return (
    <Panel title="Anzeige">
      <div className="flex max-w-2xl flex-col gap-4 pb-4">
        <Toggle
          checked={showSources}
          onChange={setShowSources}
          label="Quellen anzeigen"
          description="Blendet bei Analysen, Nachrichten und Ideen die Quellenliste mit Seriositätseinordnung ein. Standard: aus – Quellen werden trotzdem immer gespeichert."
        />
        <Field
          label="Mindestseriosität für die Anzeige"
          htmlFor="min-cred"
          hint="Quellen unterhalb dieses Werts werden in Quellenlisten ausgeblendet (0 = alle anzeigen). Die Seriositätsangabe selbst bleibt sichtbar."
        >
          <div className="flex flex-wrap items-center gap-3">
            <input
              id="min-cred"
              type="range"
              min={0}
              max={100}
              step={5}
              value={minCredibility}
              onChange={(e) => setMinCredibility(Number(e.target.value))}
              className="w-56 accent-[var(--mi-accent)]"
              aria-valuetext={`${minCredibility} von 100`}
            />
            <span className="w-10 text-sm tabular-nums">{minCredibility}</span>
            <CredibilityBadge score={minCredibility} />
          </div>
        </Field>
        <div className="rounded border border-line bg-surface p-3 text-xs leading-relaxed text-muted">
          <p>
            <strong className="text-fg">So ist die Seriosität zu verstehen:</strong> Jede Quelle erhält eine Einordnung
            von 0 bis 100 (hoch · mittel · niedrig · unbekannt). Sie beruht auf Quellentyp (Behörde/Unternehmen,
            Agentur, Fachmedium, Blog/Podcast, Video/Forum), Transparenz, erkennbaren Interessenkonflikten (z. B.
            Werbung, Affiliate), reißerischer Sprache, Bestätigung durch seriöse Quellen und der bisherigen
            Trefferbilanz. Sie ist eine Einordnung, kein Wahrheitsurteil.
          </p>
          <p className="mt-2">
            Inhalte aus sozialen Medien, Videos, Podcasts und Blogs gelten grundsätzlich als <strong className="text-fg">Meinung</strong>,
            nicht als bestätigte Tatsache. Unterhalb der Signalschwelle fließen Quellen nie in Scores, Alarme oder Ideen ein.
          </p>
        </div>
      </div>
    </Panel>
  );
}

// --------------------------------------------------------------------------- Zusätzliche Quellen (Admin)
function SocialPanel({ secrets }: { secrets: SecretStatus[] | undefined }) {
  const canAdmin = useCanAdmin();
  const s = useSetting<SocialSources>("social_sources");
  const providers = useSetting<Record<string, boolean>>("providers");
  const [ch, setCh] = useState<YoutubeChannel>({ channel_id: "", name: "", note: "" });
  const [feed, setFeed] = useState<PodcastFeed>({ name: "", url: "", lang: "de" });

  if (s.query.isPending || providers.query.isPending) return <Panel title="Zusätzliche Quellen"><Loading rows={4} /></Panel>;
  if (s.query.isError) return <Panel title="Zusätzliche Quellen"><ErrorState error={s.query.error} retry={() => void s.query.refetch()} /></Panel>;
  const d = s.draft;
  if (!d) return null;
  const set = (patch: Partial<SocialSources>) => s.setDraft({ ...d, ...patch });
  const prov = providers.draft ?? {};
  const toggleProvider = async (name: string, v: boolean) => {
    providers.setDraft({ ...prov, [name]: v });
    await providers.save({ [name]: v });
  };
  const disabled = !canAdmin;
  const chOk = /^[A-Za-z0-9_-]{3,64}$/.test(ch.channel_id.trim());
  const feedOk = /^https?:\/\/\S+$/.test(feed.url.trim()) && feed.name.trim().length > 0;

  return (
    <Panel title="Zusätzliche Quellen">
      <div className="flex max-w-3xl flex-col gap-6 pb-4">
        {!canAdmin ? <AdminOnlyNote /> : null}
        <p className="text-sm text-muted">
          Es werden nur offizielle Schnittstellen und öffentliche RSS-Feeds genutzt (Titel, Beschreibungen, Metadaten).
          Jede Quelle wird automatisch eingeordnet; die Einordnung lässt sich unten manuell übersteuern.
        </p>

        {/* YouTube */}
        <section className="flex flex-col gap-3" aria-labelledby="yt-h">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 id="yt-h" className="text-sm font-medium">YouTube</h3>
            <KeyState items={secrets} name="YOUTUBE_API_KEY" />
          </div>
          <Toggle
            checked={Boolean(prov.youtube)}
            onChange={(v) => void toggleProvider("youtube", v)}
            disabled={disabled}
            label="YouTube auswerten"
            description="Benötigt einen YouTube-Data-API-Schlüssel (v3): in der Google Cloud Console ein Projekt anlegen, die „YouTube Data API v3“ aktivieren und unter „APIs & Dienste › Anmeldedaten“ einen API-Schlüssel erstellen. Hinterlegen unter „Datenquellen & Schlüssel“ als YOUTUBE_API_KEY. Abgerufen werden nur Metadaten (Titel, Beschreibung, Kanal, Veröffentlichung) – keine Transkripte."
          />
          <div>
            <p className="mb-1.5 text-xs font-medium text-muted">Kanäle</p>
            {d.youtube_channels.length ? (
              <ul className="divide-y divide-line rounded border border-line">
                {d.youtube_channels.map((c) => (
                  <li key={c.channel_id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                    <span className="min-w-0">
                      <span className="font-medium">{c.name || c.channel_id}</span>{" "}
                      <span className="font-mono text-xs text-faint">{c.channel_id}</span>
                      {c.note ? <span className="block text-xs text-muted">{c.note}</span> : null}
                    </span>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={disabled}
                      aria-label={`Kanal ${c.name || c.channel_id} entfernen`}
                      onClick={() => set({ youtube_channels: d.youtube_channels.filter((x) => x.channel_id !== c.channel_id) })}
                    >
                      <Trash2 className="size-4" aria-hidden />
                    </Button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-faint">Noch keine Kanäle.</p>
            )}
            <div className="mt-2 grid gap-2 sm:grid-cols-[1fr_1fr_1.4fr_auto]">
              <Input aria-label="Kanal-ID" placeholder="Kanal-ID (UC…)" value={ch.channel_id} disabled={disabled} onChange={(e) => setCh({ ...ch, channel_id: e.target.value })} />
              <Input aria-label="Kanalname" placeholder="Name" value={ch.name} disabled={disabled} onChange={(e) => setCh({ ...ch, name: e.target.value })} />
              <Input aria-label="Notiz zum Kanal" placeholder="Notiz (optional)" value={ch.note} disabled={disabled} onChange={(e) => setCh({ ...ch, note: e.target.value })} />
              <Button
                variant="secondary"
                disabled={disabled || !chOk || d.youtube_channels.some((x) => x.channel_id === ch.channel_id.trim())}
                onClick={() => {
                  set({ youtube_channels: [...d.youtube_channels, { channel_id: ch.channel_id.trim(), name: ch.name.trim(), note: ch.note.trim() }] });
                  setCh({ channel_id: "", name: "", note: "" });
                }}
              >
                <Plus className="size-4" aria-hidden /> Kanal
              </Button>
            </div>
            <p className="mt-1 text-xs text-faint">Die Kanal-ID steht in der Kanal-URL (youtube.com/channel/UC…).</p>
          </div>
          <StringListEditor
            label="Suchbegriffe"
            values={d.youtube_queries}
            onChange={(v) => set({ youtube_queries: v })}
            placeholder="z. B. DAX Analyse"
            disabled={disabled}
          />
        </section>

        {/* Podcasts / Blogs */}
        <section className="flex flex-col gap-3" aria-labelledby="pod-h">
          <h3 id="pod-h" className="text-sm font-medium">Podcasts, Blogs und Newsletter (RSS)</h3>
          <Toggle
            checked={Boolean(prov.podcasts)}
            onChange={(v) => void toggleProvider("podcasts", v)}
            disabled={disabled}
            label="Feeds auswerten"
            description="Kein Schlüssel nötig. Es werden nur Titel und Beschreibungen gelesen."
          />
          {d.podcast_feeds.length ? (
            <ul className="divide-y divide-line rounded border border-line">
              {d.podcast_feeds.map((f) => (
                <li key={f.url} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                  <span className="min-w-0">
                    <span className="font-medium">{f.name}</span> <span className="text-xs text-faint">({f.lang})</span>
                    <span className="block truncate font-mono text-xs text-muted">{f.url}</span>
                  </span>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={disabled}
                    aria-label={`Feed ${f.name} entfernen`}
                    onClick={() => set({ podcast_feeds: d.podcast_feeds.filter((x) => x.url !== f.url) })}
                  >
                    <Trash2 className="size-4" aria-hidden />
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-faint">Noch keine Feeds.</p>
          )}
          <div className="grid gap-2 sm:grid-cols-[1fr_1.6fr_8rem_auto]">
            <Input aria-label="Feed-Name" placeholder="Name" value={feed.name} disabled={disabled} onChange={(e) => setFeed({ ...feed, name: e.target.value })} />
            <Input aria-label="Feed-Adresse" placeholder="https://…/feed.xml" value={feed.url} disabled={disabled} onChange={(e) => setFeed({ ...feed, url: e.target.value })} />
            <Select aria-label="Sprache" options={LANGS} value={feed.lang} disabled={disabled} onChange={(e) => setFeed({ ...feed, lang: e.target.value })} />
            <Button
              variant="secondary"
              disabled={disabled || !feedOk || d.podcast_feeds.some((x) => x.url === feed.url.trim())}
              onClick={() => {
                set({ podcast_feeds: [...d.podcast_feeds, { name: feed.name.trim(), url: feed.url.trim(), lang: feed.lang }] });
                setFeed({ name: "", url: "", lang: "de" });
              }}
            >
              <Plus className="size-4" aria-hidden /> Feed
            </Button>
          </div>
          <p className="text-xs text-faint">Nur http- oder https-Adressen.</p>
        </section>

        {/* Reddit */}
        <section className="flex flex-col gap-3" aria-labelledby="rd-h">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 id="rd-h" className="text-sm font-medium">Reddit (optional)</h3>
            <span className="flex gap-1.5">
              <KeyState items={secrets} name="REDDIT_CLIENT_ID" />
              <KeyState items={secrets} name="REDDIT_CLIENT_SECRET" />
            </span>
          </div>
          <Toggle
            checked={Boolean(prov.reddit)}
            onChange={(v) => void toggleProvider("reddit", v)}
            disabled={disabled}
            label="Reddit auswerten"
            description="Nur mit eigenen Reddit-API-Zugangsdaten (eigene App unter reddit.com/prefs/apps anlegen; Client-ID und Secret unter „Datenquellen & Schlüssel“ hinterlegen). Beiträge gelten immer als Meinung."
          />
          <StringListEditor
            label="Subreddits"
            values={d.reddit_subreddits}
            onChange={(v) => set({ reddit_subreddits: v.map((x) => x.replace(/^\/?r\//, "")) })}
            placeholder="z. B. eupersonalfinance"
            prefix="r/"
            disabled={disabled}
          />
        </section>
        {providers.error ? <p role="alert" className="text-sm text-down">{providers.error}</p> : null}

        <SaveBar
          onSave={() =>
            void s.save({
              youtube_channels: d.youtube_channels,
              youtube_queries: d.youtube_queries,
              podcast_feeds: d.podcast_feeds,
              reddit_subreddits: d.reddit_subreddits,
            })
          }
          onReset={() => void s.reset()}
          saving={s.saving}
          error={s.error}
          savedAt={s.savedAt}
          disabled={disabled}
          label="Quellen speichern"
        />
      </div>
    </Panel>
  );
}

// --------------------------------------------------------------------------- Seriositätsschwellen (Admin)
function overrideScore(v: number | { score: number; note: string }): { score: number; note: string } {
  return typeof v === "number" ? { score: v, note: "" } : { score: v.score, note: v.note ?? "" };
}

function CredibilityPanel() {
  const canAdmin = useCanAdmin();
  const c = useSetting<CredibilitySettings>("credibility");
  const [key, setKey] = useState("");
  const [score, setScore] = useState(50);
  const [note, setNote] = useState("");

  if (c.query.isPending) return <Panel title="Seriositätsschwellen"><Loading rows={3} /></Panel>;
  if (c.query.isError) return <Panel title="Seriositätsschwellen"><ErrorState error={c.query.error} retry={() => void c.query.refetch()} /></Panel>;
  const d = c.draft;
  if (!d) return null;
  const disabled = !canAdmin;
  const entries = Object.entries(d.overrides ?? {}).map(([k, v]) => [k, overrideScore(v)] as const);

  return (
    <Panel title="Seriositätsschwellen und Übersteuerungen">
      <div className="flex max-w-3xl flex-col gap-4 pb-4">
        {!canAdmin ? <AdminOnlyNote /> : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Mindestwert für Signale" htmlFor="cred-sig" hint="Darunter fließt eine Quelle nie in Scores, Alarme oder Ideen ein.">
            <NumberInput id="cred-sig" value={d.min_score_for_signals} min={0} max={100} step={5} disabled={disabled}
              onChange={(v) => c.setDraft({ ...d, min_score_for_signals: Math.max(0, Math.min(100, v)) })} />
          </Field>
          <Field label="Mindestwert für den Nachrichtenstrom" htmlFor="cred-feed" hint="Darunter wird ein Beitrag gar nicht erst übernommen.">
            <NumberInput id="cred-feed" value={d.min_score_for_feed} min={0} max={100} step={5} disabled={disabled}
              onChange={(v) => c.setDraft({ ...d, min_score_for_feed: Math.max(0, Math.min(100, v)) })} />
          </Field>
        </div>

        <div>
          <p className="mb-1.5 text-xs font-medium text-muted">Manuelle Einordnung einzelner Quellen</p>
          {entries.length ? (
            <ul className="divide-y divide-line rounded border border-line">
              {entries.map(([k, v]) => (
                <li key={k} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                  <span className="min-w-0">
                    <span className="font-mono text-xs">{k}</span>
                    {v.note ? <span className="block text-xs text-muted">{v.note}</span> : null}
                  </span>
                  <span className="flex items-center gap-2">
                    <CredibilityBadge score={v.score} />
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={disabled}
                      aria-label={`Übersteuerung ${k} entfernen`}
                      onClick={() => {
                        const next = { ...d.overrides };
                        delete next[k];
                        c.setDraft({ ...d, overrides: next });
                      }}
                    >
                      <Trash2 className="size-4" aria-hidden />
                    </Button>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-faint">Keine Übersteuerungen – es gilt die automatische Einordnung.</p>
          )}
          <div className="mt-2 grid gap-2 sm:grid-cols-[1.4fr_6rem_1.4fr_auto]">
            <Input aria-label="Quellenschlüssel" placeholder="Quelle, z. B. youtube:UC… oder Domain" value={key} disabled={disabled} onChange={(e) => setKey(e.target.value)} />
            <Input aria-label="Seriosität 0 bis 100" type="number" min={0} max={100} value={score} disabled={disabled}
              onChange={(e) => setScore(Math.max(0, Math.min(100, Number(e.target.value) || 0)))} />
            <Input aria-label="Begründung" placeholder="Begründung (optional)" value={note} disabled={disabled} onChange={(e) => setNote(e.target.value)} />
            <Button
              variant="secondary"
              disabled={disabled || !key.trim()}
              onClick={() => {
                c.setDraft({ ...d, overrides: { ...d.overrides, [key.trim()]: { score, note: note.trim() } } });
                setKey("");
                setNote("");
              }}
            >
              <Plus className="size-4" aria-hidden /> Hinzufügen
            </Button>
          </div>
        </div>

        <SaveBar
          onSave={() =>
            void c.save({ overrides: d.overrides ?? {}, min_score_for_signals: d.min_score_for_signals, min_score_for_feed: d.min_score_for_feed })
          }
          onReset={() => void c.reset()}
          saving={c.saving}
          error={c.error}
          savedAt={c.savedAt}
          disabled={disabled}
        />
      </div>
    </Panel>
  );
}

export function SourcesTab() {
  const canAdmin = useCanAdmin();
  const secrets = useApi<{ items: SecretStatus[] }>("/v1/settings/secrets", { enabled: canAdmin });
  return (
    <div className="flex flex-col gap-6">
      <DisplayPanel />
      <SocialPanel secrets={secrets.data?.items} />
      <CredibilityPanel />
    </div>
  );
}
