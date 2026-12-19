"use client";
/**
 * Quellenregister (Seriosität, Trefferbilanz, Übersteuerung), Abrufzustand der Quellen und Verwaltung
 * zusätzlicher Quellen (YouTube-Kanäle/Suchbegriffe, Podcasts/Blogs/Newsletter, Reddit).
 */
import { Plus, Search, Trash2 } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";

import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { CredibilityBadge } from "@/components/ui/CredibilityBadge";
import { Input } from "@/components/ui/Input";
import { Panel } from "@/components/ui/Panel";
import { Select } from "@/components/ui/Select";
import { Empty, ErrorState, Loading } from "@/components/ui/States";
import { Toggle } from "@/components/ui/Toggle";
import { api, errorMessage, useApi, useApiMutation } from "@/lib/api";
import { fmtDateTime, fmtRelative } from "@/lib/format";
import { useSourcePrefs } from "@/lib/prefs";
import { isAdmin, useSession } from "@/lib/session";
import { MEDIA_TYPE_OPTIONS, type SocialSources, type SourceEntry, type YoutubeChannelHit } from "@/lib/types/news";

import { useFeeds, useSources } from "./hooks";

const SORTS = [
  { value: "articles", label: "Nach Anzahl Meldungen" },
  { value: "score", label: "Nach Seriosität" },
  { value: "hit_rate", label: "Nach Trefferquote" },
  { value: "last_seen", label: "Zuletzt gesehen" },
  { value: "name", label: "Nach Name" },
];

function SourcePrefsPanel() {
  const { showSources, setShowSources, minCredibility, setMinCredibility } = useSourcePrefs();
  return (
    <Panel title="Anzeige">
      <div className="grid gap-4 md:grid-cols-2">
        <Toggle
          checked={showSources}
          onChange={setShowSources}
          label="Quellen anzeigen"
          description="Quelle, Link und Autor je Meldung einblenden. Ausgeschaltet bleibt die Seriositätseinordnung sichtbar; Quellen lassen sich je Eintrag aufklappen."
        />
        <label className="text-sm text-fg">
          Mindestseriosität im Feed
          <Select
            className="mt-1"
            value={String(minCredibility)}
            onChange={(e) => setMinCredibility(Number(e.target.value))}
            options={[
              { value: "0", label: "Alle Meldungen" },
              { value: "40", label: "ab mittel (≥ 40)" },
              { value: "70", label: "nur hoch (≥ 70)" },
            ]}
          />
        </label>
      </div>
    </Panel>
  );
}

function TrackRecord({ s }: { s: SourceEntry }) {
  const t = s.track_record;
  if (!t.evaluated && !t.open) return <span className="text-faint">–</span>;
  return (
    <span className="text-xs">
      {t.evaluated ? (
        <>
          <span className="num text-fg">{t.hit_rate !== null ? `${Math.round(t.hit_rate * 100)} %` : "–"}</span>
          <span className="text-muted">
            {" "}
            ({t.hits ?? 0} von {t.evaluated})
          </span>
        </>
      ) : null}
      {t.open ? <span className="ml-1 text-faint">{t.open} offen</span> : null}
    </span>
  );
}

function OverrideEditor({ s, onDone }: { s: SourceEntry; onDone: () => void }) {
  const [score, setScore] = useState(String(s.override?.score ?? Math.round(s.score ?? 50)));
  const [note, setNote] = useState(s.override?.note ?? "");
  const m = useApiMutation<{ score: number | null; note: string | null }, SourceEntry>(
    "PUT",
    `/v1/news/sources/${encodeURIComponent(s.source_key).replace(/%3A/gi, ":").replace(/%2F/gi, "/")}`,
    { invalidate: ["/v1/news"] },
  );
  const n = Number(score);
  const valid = score !== "" && Number.isFinite(n) && n >= 0 && n <= 100;
  return (
    <div className="mt-2 flex flex-wrap items-end gap-2 rounded-md border border-line p-2 text-xs">
      <label>
        Seriosität (0–100)
        <Input type="number" min={0} max={100} value={score} onChange={(e) => setScore(e.target.value)} className="w-24" />
      </label>
      <label className="min-w-48 flex-1">
        Begründung
        <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
      </label>
      <Button size="sm" variant="primary" disabled={!valid} loading={m.isPending} onClick={() => m.mutate({ score: n, note: note.trim() || null }, { onSuccess: onDone })}>
        Speichern
      </Button>
      {s.override ? (
        <Button size="sm" variant="ghost" loading={m.isPending} onClick={() => m.mutate({ score: null, note: null }, { onSuccess: onDone })}>
          Übersteuerung entfernen
        </Button>
      ) : null}
      {m.error ? <span className="text-down">{errorMessage(m.error)}</span> : null}
    </div>
  );
}

function SourceRow({ s, admin }: { s: SourceEntry; admin: boolean }) {
  const [edit, setEdit] = useState(false);
  const [why, setWhy] = useState(false);
  return (
    <li className="py-2.5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="min-w-0 max-w-full truncate text-sm font-medium text-fg">{s.name ?? s.source_key}</span>
        <Badge>{s.media_type_label}</Badge>
        <CredibilityBadge score={s.score} label={s.label} />
        {s.override ? <Badge tone="info">übersteuert</Badge> : null}
        {!s.signal_eligible ? <span className="text-xs text-faint">nicht signalfähig</span> : null}
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
        <span className="font-mono text-faint">{s.source_key}</span>
        <span>
          <span className="num text-fg">{s.articles}</span> Meldungen
        </span>
        <span>
          Trefferbilanz <TrackRecord s={s} />
        </span>
        <span title={fmtDateTime(s.last_seen)}>zuletzt {fmtRelative(s.last_seen)}</span>
        <button type="button" className="text-muted hover:text-fg" onClick={() => setWhy((w) => !w)} aria-expanded={why}>
          Begründung
        </button>
        {admin ? (
          <button type="button" className="text-accent hover:underline" onClick={() => setEdit((e) => !e)} aria-expanded={edit}>
            Übersteuern
          </button>
        ) : null}
      </div>
      {why ? (
        <ul className="mt-1 space-y-0.5 text-xs">
          {s.factors.map((f, i) => (
            <li key={`${f.name}-${i}`} className="text-muted">
              <span className="num mr-2 inline-block w-8 text-right">{f.effect === null ? "" : f.effect > 0 ? `+${f.effect}` : f.effect}</span>
              {f.text}
            </li>
          ))}
          {s.override?.note ? <li className="text-muted">Übersteuerung: {s.override.note}</li> : null}
        </ul>
      ) : null}
      {edit && admin ? <OverrideEditor s={s} onDone={() => setEdit(false)} /> : null}
    </li>
  );
}

function Registry({ admin }: { admin: boolean }) {
  const [q, setQ] = useState("");
  const [mediaType, setMediaType] = useState("");
  const [sort, setSort] = useState("articles");
  const [cursor, setCursor] = useState<string | null>(null);
  const r = useSources({ q: q.trim() || null, media_type: mediaType || null, sort, limit: 50, cursor });
  return (
    <Panel title="Quellenregister" footer={r.data?.note}>
      <div className="mb-2 grid gap-2 sm:grid-cols-3">
        <Input type="search" placeholder="Quelle suchen …" value={q} onChange={(e) => { setQ(e.target.value); setCursor(null); }} aria-label="Quelle suchen" />
        <Select
          aria-label="Medientyp"
          value={mediaType}
          onChange={(e) => { setMediaType(e.target.value); setCursor(null); }}
          options={[{ value: "", label: "Alle Medien" }, ...MEDIA_TYPE_OPTIONS]}
        />
        <Select aria-label="Sortierung" value={sort} onChange={(e) => { setSort(e.target.value); setCursor(null); }} options={SORTS} />
      </div>
      {r.data ? (
        <p className="mb-1 text-xs text-faint">
          Unter {r.data.thresholds.min_score_for_signals} Punkten fließen Beiträge nie in Scores, Alarme oder Ideen ein. Trefferbilanz: Kursaussagen der
          Quelle werden als Prognose (1 Monat) archiviert und nach Fälligkeit ausgewertet.
        </p>
      ) : null}
      {r.isLoading ? (
        <Loading rows={5} />
      ) : r.error ? (
        <ErrorState error={r.error} retry={() => r.refetch()} />
      ) : !r.data?.items.length ? (
        <Empty title="Noch keine Quellen" hint="Quellen erscheinen hier, sobald Meldungen eingegangen sind." />
      ) : (
        <>
          <ul className="divide-y divide-line">
            {r.data.items.map((s) => (
              <SourceRow key={s.source_key} s={s} admin={admin} />
            ))}
          </ul>
          <div className="mt-2 flex gap-2">
            {cursor ? (
              <Button size="sm" variant="ghost" onClick={() => setCursor(null)}>
                Zum Anfang
              </Button>
            ) : null}
            {r.data.next_cursor ? (
              <Button size="sm" onClick={() => setCursor(r.data!.next_cursor)}>
                Weitere
              </Button>
            ) : null}
          </div>
        </>
      )}
    </Panel>
  );
}

function FeedStatus() {
  const f = useFeeds();
  const session = useSession();
  const ingest = useApiMutation<undefined, { job_id: number | null }>("POST", "/v1/news/ingest");
  return (
    <Panel
      title="Abrufzustand"
      actions={
        isAdmin(session) ? (
          <Button size="sm" variant="ghost" loading={ingest.isPending} onClick={() => ingest.mutate(undefined)}>
            Jetzt abrufen
          </Button>
        ) : null
      }
    >
      {f.isLoading ? (
        <Loading rows={3} />
      ) : f.error ? (
        <ErrorState error={f.error} retry={() => f.refetch()} />
      ) : !f.data?.items.length ? (
        <Empty title="Keine Quellen konfiguriert" hint="RSS-Feeds unter Einstellungen › Datenquellen, weitere Quellen unten." />
      ) : (
        <>
          <ul className="divide-y divide-line text-xs">
            {f.data.items.map((s) => (
              <li key={s.key} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5">
                <span className="min-w-0 max-w-full truncate text-sm text-fg">{s.name}</span>
                <Badge>{s.provider}</Badge>
                {!s.available ? (
                  <Badge tone="warning">{s.reason ?? "nicht verfügbar"}</Badge>
                ) : s.error ? (
                  <Badge tone="negative" title={s.error}>
                    Fehler ({s.consecutive_errors})
                  </Badge>
                ) : s.last_ok_at ? (
                  <Badge tone="positive">ok</Badge>
                ) : (
                  <Badge>ausstehend</Badge>
                )}
                <span className="text-muted">alle {Math.round(s.interval_seconds / 60)} Min.</span>
                {s.last_ok_at ? <span className="text-muted">zuletzt {fmtRelative(s.last_ok_at)}</span> : null}
                {s.items_new_last ? <span className="text-muted">{s.items_new_last} neu</span> : null}
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-faint">
            YouTube nur über offizielle Data API (Schlüssel {f.data.youtube_api_key ? "hinterlegt" : "fehlt – nur Kanal-RSS"}) und öffentliche Kanal-RSS-Feeds; keine
            Transkripte fremder Videos. Reddit nur mit eigenem API-Zugang (standardmäßig aus). X/Twitter ist nicht angebunden.
          </p>
        </>
      )}
      {ingest.isSuccess ? <p className="mt-1 text-xs text-muted">Abruf eingereiht.</p> : null}
      {ingest.error ? <p className="mt-1 text-xs text-down">{errorMessage(ingest.error)}</p> : null}
    </Panel>
  );
}

const EMPTY_SOCIAL: SocialSources = { youtube_channels: [], youtube_queries: [], podcast_feeds: [], reddit_subreddits: [] };

function ListEditor<T>({
  items,
  render,
  onRemove,
}: {
  items: T[];
  render: (t: T) => ReactNode;
  onRemove: (i: number) => void;
}) {
  if (!items.length) return <p className="text-xs text-faint">Noch keine Einträge.</p>;
  return (
    <ul className="divide-y divide-line text-sm">
      {items.map((t, i) => (
        <li key={i} className="flex items-center justify-between gap-2 py-1">
          <span className="min-w-0 truncate">{render(t)}</span>
          <button type="button" className="text-muted hover:text-down" onClick={() => onRemove(i)} aria-label="Entfernen">
            <Trash2 className="size-4" aria-hidden />
          </button>
        </li>
      ))}
    </ul>
  );
}

function SocialSourcesEditor() {
  const s = useApi<{ key: string; value: SocialSources }>("/v1/settings/social_sources");
  const [draft, setDraft] = useState<SocialSources | null>(null);
  const [ytQuery, setYtQuery] = useState("");
  const [ytHits, setYtHits] = useState<YoutubeChannelHit[] | null>(null);
  const [ytErr, setYtErr] = useState<string | null>(null);
  const [ytBusy, setYtBusy] = useState(false);
  const [channelId, setChannelId] = useState("");
  const [term, setTerm] = useState("");
  const [pod, setPod] = useState({ name: "", url: "", lang: "de" });
  const [sub, setSub] = useState("");
  const save = useApiMutation<SocialSources, unknown>("PUT", "/v1/settings/social_sources", {
    invalidate: ["/v1/settings/social_sources", "/v1/news/sources/feeds"],
  });

  useEffect(() => {
    if (s.data && draft === null) setDraft({ ...EMPTY_SOCIAL, ...s.data.value });
  }, [s.data, draft]);

  if (s.isLoading || (!draft && !s.error)) return <Loading rows={3} />;
  if (s.error) return <ErrorState error={s.error} retry={() => s.refetch()} />;
  const d = draft as SocialSources;
  const set = (patch: Partial<SocialSources>) => setDraft({ ...d, ...patch });
  const dirty = JSON.stringify(d) !== JSON.stringify({ ...EMPTY_SOCIAL, ...s.data?.value });

  const searchYt = async () => {
    setYtBusy(true);
    setYtErr(null);
    try {
      const res = await api<{ items: YoutubeChannelHit[] }>("/v1/news/sources/youtube/search", { query: { q: ytQuery.trim() } });
      setYtHits(res.items);
    } catch (e) {
      setYtErr(errorMessage(e));
      setYtHits(null);
    } finally {
      setYtBusy(false);
    }
  };
  const addChannel = (channel_id: string, name: string) => {
    if (d.youtube_channels.some((c) => c.channel_id === channel_id)) return;
    set({ youtube_channels: [...d.youtube_channels, { channel_id, name }] });
  };
  const channelValid = /^UC[0-9A-Za-z_-]{22}$/.test(channelId.trim());
  const podValid = /^https:\/\/\S+$/.test(pod.url.trim()) && pod.name.trim().length > 0;

  return (
    <div className="flex flex-col gap-5">
      <p className="text-xs text-muted">
        Inhalte aus Video, Podcast, Blog, Newsletter und Foren gelten als Meinung bzw. Gerücht, bis eine seriöse Quelle dasselbe Ereignis bestätigt. Sie werden
        nach Seriosität eingeordnet und fließen unter der Mindestseriosität nie in Scores oder Alarme ein.
      </p>
      <section>
        <h3 className="mb-1 text-sm font-medium text-fg">YouTube-Kanäle</h3>
        <div className="flex flex-wrap gap-2">
          <Input value={ytQuery} onChange={(e) => setYtQuery(e.target.value)} placeholder="Kanal suchen (offizielle API)" className="max-w-xs" aria-label="YouTube-Kanal suchen" />
          <Button size="sm" onClick={searchYt} disabled={ytQuery.trim().length < 2} loading={ytBusy}>
            <Search aria-hidden /> Suchen
          </Button>
        </div>
        {ytErr ? <p className="mt-1 text-xs text-warn">{ytErr}</p> : null}
        {ytHits ? (
          ytHits.length ? (
            <ul className="mt-2 divide-y divide-line rounded-md border border-line text-sm">
              {ytHits.map((h) => (
                <li key={h.channel_id} className="flex items-center justify-between gap-2 px-2 py-1.5">
                  <span className="min-w-0">
                    <span className="font-medium">{h.name}</span>
                    <span className="ml-2 text-xs text-muted">{h.examples.slice(0, 1).join("")}</span>
                  </span>
                  <Button size="sm" variant="ghost" disabled={h.configured || d.youtube_channels.some((c) => c.channel_id === h.channel_id)} onClick={() => addChannel(h.channel_id, h.name)}>
                    <Plus aria-hidden /> Hinzufügen
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-1 text-xs text-muted">Keine Kanäle gefunden.</p>
          )
        ) : null}
        <div className="mt-2 flex flex-wrap gap-2">
          <Input value={channelId} onChange={(e) => setChannelId(e.target.value)} placeholder="Kanal-ID (UC…)" className="max-w-xs font-mono" aria-label="Kanal-ID" />
          <Button
            size="sm"
            disabled={!channelValid}
            onClick={() => {
              addChannel(channelId.trim(), channelId.trim());
              setChannelId("");
            }}
          >
            <Plus aria-hidden /> Per ID hinzufügen
          </Button>
        </div>
        <div className="mt-2">
          <ListEditor
            items={d.youtube_channels}
            render={(c) => (
              <>
                {c.name || c.channel_id} <span className="font-mono text-xs text-faint">{c.channel_id}</span>
              </>
            )}
            onRemove={(i) => set({ youtube_channels: d.youtube_channels.filter((_, j) => j !== i) })}
          />
        </div>
      </section>
      <section>
        <h3 className="mb-1 text-sm font-medium text-fg">YouTube-Suchbegriffe</h3>
        <p className="mb-1 text-xs text-faint">Benötigt YOUTUBE_API_KEY; je Begriff höchstens alle 6 Stunden (Kontingent).</p>
        <div className="flex flex-wrap gap-2">
          <Input value={term} onChange={(e) => setTerm(e.target.value)} placeholder="z. B. DAX Analyse" className="max-w-xs" maxLength={120} aria-label="Suchbegriff" />
          <Button
            size="sm"
            disabled={!term.trim()}
            onClick={() => {
              set({ youtube_queries: [...new Set([...d.youtube_queries, term.trim()])] });
              setTerm("");
            }}
          >
            <Plus aria-hidden /> Hinzufügen
          </Button>
        </div>
        <div className="mt-2">
          <ListEditor items={d.youtube_queries} render={(t) => t} onRemove={(i) => set({ youtube_queries: d.youtube_queries.filter((_, j) => j !== i) })} />
        </div>
      </section>
      <section>
        <h3 className="mb-1 text-sm font-medium text-fg">Podcasts, Blogs, Newsletter (RSS)</h3>
        <div className="grid gap-2 sm:grid-cols-[1fr_2fr_6rem_auto]">
          <Input value={pod.name} onChange={(e) => setPod({ ...pod, name: e.target.value })} placeholder="Name" maxLength={200} aria-label="Name" />
          <Input value={pod.url} onChange={(e) => setPod({ ...pod, url: e.target.value })} placeholder="https://…/feed.xml" maxLength={500} aria-label="Feed-URL" />
          <Select
            aria-label="Sprache"
            value={pod.lang}
            onChange={(e) => setPod({ ...pod, lang: e.target.value })}
            options={[
              { value: "de", label: "Deutsch" },
              { value: "en", label: "Englisch" },
            ]}
          />
          <Button
            size="sm"
            disabled={!podValid}
            onClick={() => {
              set({ podcast_feeds: [...d.podcast_feeds, { name: pod.name.trim(), url: pod.url.trim(), lang: pod.lang }] });
              setPod({ name: "", url: "", lang: pod.lang });
            }}
          >
            <Plus aria-hidden /> Hinzufügen
          </Button>
        </div>
        <div className="mt-2">
          <ListEditor
            items={d.podcast_feeds}
            render={(p) => (
              <>
                {p.name} <span className="text-xs text-faint">{p.url}</span>
              </>
            )}
            onRemove={(i) => set({ podcast_feeds: d.podcast_feeds.filter((_, j) => j !== i) })}
          />
        </div>
      </section>
      <section>
        <h3 className="mb-1 text-sm font-medium text-fg">Reddit (optional)</h3>
        <p className="mb-1 text-xs text-faint">Nur über die offizielle API mit eigenen Zugangsdaten; Anbieter „reddit“ ist standardmäßig ausgeschaltet.</p>
        <div className="flex flex-wrap gap-2">
          <Input value={sub} onChange={(e) => setSub(e.target.value)} placeholder="Subreddit (ohne r/)" className="max-w-xs" maxLength={50} aria-label="Subreddit" />
          <Button
            size="sm"
            disabled={!/^(r\/)?[A-Za-z0-9_]{2,50}$/.test(sub.trim())}
            onClick={() => {
              set({ reddit_subreddits: [...new Set([...d.reddit_subreddits, sub.trim().replace(/^r\//, "")])] });
              setSub("");
            }}
          >
            <Plus aria-hidden /> Hinzufügen
          </Button>
        </div>
        <div className="mt-2">
          <ListEditor items={d.reddit_subreddits} render={(t) => `r/${t}`} onRemove={(i) => set({ reddit_subreddits: d.reddit_subreddits.filter((_, j) => j !== i) })} />
        </div>
      </section>
      <div className="flex items-center gap-3">
        <Button variant="primary" size="sm" disabled={!dirty} loading={save.isPending} onClick={() => save.mutate(d)}>
          Quellen speichern
        </Button>
        {dirty ? (
          <Button size="sm" variant="ghost" onClick={() => setDraft({ ...EMPTY_SOCIAL, ...s.data?.value })}>
            Verwerfen
          </Button>
        ) : null}
        {save.isSuccess && !dirty ? <span className="text-xs text-up">Gespeichert</span> : null}
        {save.error ? <span className="text-xs text-down">{errorMessage(save.error)}</span> : null}
      </div>
    </div>
  );
}

export function SourcesView() {
  const session = useSession();
  const admin = isAdmin(session);
  return (
    <div className="flex flex-col gap-6">
      <SourcePrefsPanel />
      <Registry admin={admin} />
      <FeedStatus />
      {admin ? (
        <Panel title="Weitere Quellen verwalten">
          <SocialSourcesEditor />
        </Panel>
      ) : null}
    </div>
  );
}
