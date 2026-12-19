import type { Page } from "@playwright/test";

/** Synthetische API-Antworten für Shell-Tests (keine echten Marktdaten). */
export const SESSION = {
  authenticated: true,
  mfa_required: false,
  user: { id: 1, username: "testnutzer", role: "owner", totp_enabled: true },
  csrf_token: "test",
  app: { name: "Malin Paula Investieren", version: "0.0.0-test", demo_mode: true, require_2fa_setup: false },
};

export type MockState = { prefs: Record<string, unknown>; puts: number };

export async function mockApi(page: Page, baseURL: string, opts: { authenticated?: boolean } = {}): Promise<MockState> {
  const state: MockState = { prefs: {}, puts: 0 };
  // Nur für die UX-Weiterleitung in proxy.ts; die Sitzung selbst kommt aus der nachgebildeten API.
  await page.context().addCookies([{ name: "mi_session", value: "test", url: baseURL }]);
  await page.route("**/api/**", async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    const json = (status: number, body: unknown) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (path === "/api/v1/auth/session") {
      return opts.authenticated === false ? json(401, { error: { code: "nicht_angemeldet", message: "Nicht angemeldet" } }) : json(200, SESSION);
    }
    if (path === "/api/v1/me/prefs") {
      if (req.method() === "PUT") {
        state.prefs = JSON.parse(req.postData() || "{}");
        state.puts += 1;
      }
      return json(200, { prefs: state.prefs });
    }
    if (path === "/api/v1/alerts/unread-count") return json(200, { count: 2 });
    if (path === "/api/v1/search") {
      return json(200, { items: [{ id: 1, ticker: "TEST1", name: "Testinstrument Eins", asset_class: "stock", isin: null, mic: "XTST", currency: "EUR" }] });
    }
    if (path === "/api/v1/stream") return route.fulfill({ status: 503, body: "" });
    return json(404, { error: { code: "nicht_gefunden", message: "Im Test nicht nachgebildet" } });
  });
  return state;
}
