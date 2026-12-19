/**
 * Live-Aktualisierung im Browser (synthetische Daten, keine Marktdaten):
 * Stream-Snapshot → Ereignis aktualisiert den Kurs im Kopf sofort, Veraltet-Hinweis des Wächters,
 * und eine Quelle ohne Anzeigelizenz zeigt einen Hinweis statt eines Kurses.
 */
import { expect, test, type Page, type Route } from "@playwright/test";

import { mockApi } from "./mock";

const iso = (offsetS = 0) => new Date(Date.now() + offsetS * 1000).toISOString();

function quote(price: number | null, seq: number, extra: Record<string, unknown> = {}) {
  return {
    instrument_id: 1,
    ticker: "TEST1",
    name: "Testinstrument Eins",
    asset_class: "stock",
    mic: "XTST",
    currency: "EUR",
    price,
    reference_close: 100,
    reference_date: "2026-12-15",
    change: price === null ? null : price - 100,
    change_pct: price === null ? null : (price / 100 - 1) * 100,
    open: 100,
    day_high: null,
    day_low: null,
    volume: null,
    avg_volume_20d: null,
    market_cap: null,
    high_52w: null,
    low_52w: null,
    bid: null,
    ask: null,
    market_state: "open",
    seq,
    quality_flags: [],
    freshness: {
      status: "live",
      label: "Live",
      provider: "synthetic",
      license: "demo",
      event_time: iso(-1),
      received_at: iso(-1),
      delay_minutes: 0,
      age_seconds: 1,
      unofficial: false,
      market_state: "open",
    },
    ...extra,
  };
}

const DETAIL = {
  id: 1,
  ticker: "TEST1",
  name: "Testinstrument Eins",
  asset_class: "stock",
  isin: null,
  mic: "XTST",
  currency: "EUR",
  country: null,
  region: null,
  sector: null,
  industry: null,
  memberships: [],
  meta: {},
  venue: null,
  market_state: { mic: "XTST", state: "open", is_open: true, session_date: null, last_close_utc: null, next_open_utc: null, next_close_utc: null, timezone: null },
  profile: null,
  bar_intervals: {},
  has_fundamentals: false,
};

const sse = (chunks: string[]) => ({ status: 200, contentType: "text/event-stream", headers: { "cache-control": "no-cache" }, body: chunks.join("") });
const snapshot = (data: { seq: number } & Record<string, unknown>) => `retry: 500\nevent: snapshot\nid: ${data.seq}\ndata: ${JSON.stringify(data)}\n\n`;
const event = (seq: number, channel: string, data: unknown) => `id: ${seq}\ndata: ${JSON.stringify({ seq, channel, ts: iso(), data })}\n\n`;

/** Instrument-Endpunkte und Stream nachbilden; `streams` liefert je Verbindung den Inhalt. */
async function setup(page: Page, baseURL: string, restQuote: unknown, streams: (url: URL, n: number) => string[]) {
  await mockApi(page, baseURL);
  const urls: string[] = [];
  // Später registrierte Routen haben Vorrang vor mockApi.
  await page.route("**/api/v1/instruments/1**", (route: Route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/v1/instruments/1") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ...DETAIL, quote: restQuote }) });
    return route.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ error: { code: "nicht_gefunden", message: "Im Test nicht nachgebildet" } }) });
  });
  await page.route("**/api/v1/stream**", (route: Route) => {
    const url = new URL(route.request().url());
    if (url.pathname !== "/api/v1/stream") return route.fulfill({ status: 404, body: "" });
    urls.push(url.search);
    return route.fulfill(sse(streams(url, urls.length)));
  });
  return urls;
}

test.describe("Live-Aktualisierung", () => {
  test("Stream-Ereignis aktualisiert den Kurs ohne Neuladen; Wiederaufnahme ab letzter Sequenz", async ({ page, baseURL }) => {
    const urls = await setup(page, baseURL as string, quote(100, 10), (url, n) =>
      n === 1
        ? [snapshot({ seq: 10, quotes: { "1": quote(100, 10) }, data_status: { status: "ok", message: "", checked_at: iso(), groups: [] } })]
        : [event(11, "quotes", quote(101.25, 11))],
    );
    // Wiederaufnahmepunkt des Browsers mitschreiben (Last-Event-ID setzt der Browser selbst;
    // die Request-Abfangschicht von Playwright zeigt diesen Header nicht).
    await page.addInitScript(() => {
      const Orig = window.EventSource;
      const ids: string[] = [];
      (window as unknown as { __sseIds: string[] }).__sseIds = ids;
      class Recording extends Orig {
        constructor(url: string | URL, init?: EventSourceInit) {
          super(url, init);
          this.addEventListener("snapshot", (e) => ids.push(`snapshot:${(e as MessageEvent).lastEventId}`));
          this.addEventListener("message", (e) => ids.push(`message:${(e as MessageEvent).lastEventId}`));
        }
      }
      window.EventSource = Recording;
    });
    await page.goto("/instrumente/1");
    const head = page.getByRole("heading", { level: 1, name: "Testinstrument Eins" });
    await expect(head).toBeVisible();
    await expect(page.getByText("101,25", { exact: false }).first()).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/Live · vor \d+ s/).first()).toBeVisible();
    // Zweite Verbindung = Wiederaufnahme ab Snapshot-Stand 10 (kein Datenverlust, kein Duplikat).
    expect(urls.length).toBeGreaterThanOrEqual(2);
    expect(await page.evaluate(() => (window as unknown as { __sseIds: string[] }).__sseIds.slice(0, 2))).toEqual(["snapshot:10", "message:11"]);
    await expect(page.getByTestId("data-status-banner")).toHaveCount(0);
  });

  test("Veraltet-Wächter: Hinweisleiste für alle Besucher", async ({ page, baseURL }) => {
    await setup(page, baseURL as string, quote(100, 10), () => [
      snapshot({
        seq: 5,
        quotes: {},
        data_status: { status: "gestoert", message: "Kursdaten teilweise nicht aktuell.", checked_at: iso(), affected: ["Xetra"], groups: [] },
      }),
    ]);
    await page.goto("/instrumente/1");
    const banner = page.getByTestId("data-status-banner");
    await expect(banner).toBeVisible();
    await expect(banner).toContainText("Kursdaten teilweise nicht aktuell.");
    await expect(banner).toContainText("Betroffen: Xetra.");
  });

  test("ohne Anzeigelizenz: Hinweis statt Kurs (Stream schwärzt, ersetzt nie)", async ({ page, baseURL }) => {
    const hint = "Für diesen Kurs fehlt eine Anzeigelizenz.";
    // Gestalt wie mi.data.live_access.redact_quote: Stammdaten bleiben, alle Werte entfallen.
    const restricted = {
      ...quote(null, 12),
      reference_close: null,
      reference_date: null,
      open: null,
      market_state: null,
      restricted: true,
      freshness: { status: "nicht_lizenziert", label: "Nur mit lizenzierter Datenquelle verfügbar", provider: null, license: null, event_time: null, received_at: null, delay_minutes: null, age_seconds: null, unofficial: false, market_state: null, hint },
    };
    await setup(page, baseURL as string, quote(100, 10), () => [snapshot({ seq: 12, quotes: { "1": restricted } })]);
    await page.goto("/instrumente/1");
    await expect(page.getByText(hint).first()).toBeVisible();
    await expect(page.getByText("Nur mit lizenzierter Datenquelle verfügbar").first()).toBeVisible();
    await expect(page.getByText("100,00", { exact: false })).toHaveCount(0);
  });
});
