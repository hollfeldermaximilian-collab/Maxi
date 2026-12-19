/**
 * Datenquelle der Vorschau: beantwortet /api/*-Aufrufe aus einer Aufzeichnung der echten API
 * (Demo-Modus, ausschließlich synthetische Kurse). Nur lesend: alles außer GET wird abgelehnt.
 * Die Live-Verbindung (SSE) gibt es in der Vorschau nicht – sie meldet sich als getrennt.
 */
import { navigate } from "./router";

type Entry = { status: number; ct: string; body: string };

let exact: Record<string, Entry> = {};
const loose: Record<string, string> = {};
export let snapshotInfo: { recorded_at?: string; entries: number } = { entries: 0 };

const DATE_LIKE = /^\d{4}-\d{2}-\d{2}([T ][\d:.]+(Z|[+-]\d{2}:?\d{2})?)?$/;

function keyOf(path: string, sp: URLSearchParams, looseDates: boolean): string {
  const pairs = [...sp.entries()]
    .map(([k, v]) => [k, looseDates && DATE_LIKE.test(v) ? "*" : v] as const)
    .sort((a, b) => (a[0] + a[1]).localeCompare(b[0] + b[1]));
  const q = new URLSearchParams(pairs as [string, string][]).toString();
  return path + (q ? "?" + q : "");
}

export async function loadSnapshot(onProgress: (loaded: number) => void): Promise<void> {
  const res = await fetch("./data/snapshot.json");
  if (!res.ok || !res.body) throw new Error(`Aufzeichnung nicht ladbar (${res.status})`);
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.length;
    onProgress(loaded);
  }
  const text = new TextDecoder().decode(await new Blob(chunks as BlobPart[]).arrayBuffer());
  const data = JSON.parse(text) as { recorded_at?: string; responses: Record<string, Entry> };
  exact = data.responses;
  for (const k of Object.keys(exact)) {
    const [p, q = ""] = k.split("?");
    loose[keyOf(p, new URLSearchParams(q), true)] ??= k;
  }
  snapshotInfo = { recorded_at: data.recorded_at, entries: Object.keys(exact).length };
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

const realFetch = window.fetch.bind(window);

window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  const u = new URL(raw, "http://vorschau.local");
  if (!u.pathname.startsWith("/api/")) return realFetch(input, init);
  const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
  const signal = init?.signal;
  await new Promise((r) => setTimeout(r, 60 + Math.random() * 140));
  if (signal?.aborted) throw new DOMException("Abgebrochen", "AbortError");
  if (method !== "GET") {
    return json(403, {
      error: {
        code: "vorschau_nur_lesen",
        message: "Vorschau: Änderungen werden nicht gespeichert. Im echten Betrieb funktioniert diese Aktion.",
      },
    });
  }
  const path = u.pathname.slice(4);
  const e = exact[keyOf(path, u.searchParams, false)] ?? exact[loose[keyOf(path, u.searchParams, true)]];
  if (e) return new Response(e.status === 204 ? null : e.body, { status: e.status, headers: { "content-type": e.ct } });
  return json(404, {
    error: {
      code: "vorschau_fehlt",
      message: "Diese Ansicht ist in der Vorschau nicht aufgezeichnet. Im echten Betrieb werden die Daten live geladen.",
    },
  });
};

/** EventSource-Ersatz: keine Live-Verbindung in der Vorschau. */
class PreviewEventSource extends EventTarget {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSED = 2;
  readonly CONNECTING = 0;
  readonly OPEN = 1;
  readonly CLOSED = 2;
  readyState = 0;
  withCredentials = false;
  onopen: ((e: Event) => void) | null = null;
  onmessage: ((e: MessageEvent) => void) | null = null;
  onerror: ((e: Event) => void) | null = null;
  constructor(readonly url: string) {
    super();
    setTimeout(() => {
      if (this.readyState === 2) return;
      this.readyState = 2;
      const ev = new Event("error");
      this.onerror?.(ev);
      this.dispatchEvent(ev);
    }, 30);
  }
  close() {
    this.readyState = 2;
  }
}
(window as unknown as { EventSource: unknown }).EventSource = PreviewEventSource;

/** Ziele für Stellen, die im Original window.location/History direkt verwenden (per Build-Plugin umgeleitet). */
(window as unknown as { __miPreview: unknown }).__miPreview = {
  assign: (href: string) => navigate(href),
  replaceState: (_s: unknown, _t: string, url?: string) => url && navigate(url, true),
  search: () => {
    const h = window.location.hash.slice(1);
    const i = h.indexOf("?");
    return i >= 0 ? h.slice(i) : "";
  },
  pathname: () => window.location.hash.slice(1).split("?")[0] || "/",
};
