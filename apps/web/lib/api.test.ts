import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api, ApiError, buildUrl, errorMessage, keyMatches } from "./api";

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

describe("buildUrl", () => {
  it("präfixiert /api und lässt leere Parameter weg", () => {
    expect(buildUrl("/v1/search", { q: "sap", limit: 8, leer: "", nichts: null })).toBe("/api/v1/search?q=sap&limit=8");
    expect(buildUrl("v1/x")).toBe("/api/v1/x");
  });
});

describe("keyMatches", () => {
  it("vergleicht Pfadpräfixe", () => {
    expect(keyMatches(["/v1/alerts/rules", null], ["/v1/alerts"])).toBe(true);
    expect(keyMatches(["/v1/portfolio", null], ["/v1/alerts"])).toBe(false);
  });
});

describe("api", () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
    document.cookie = "mi_csrf=tok%2B1";
  });
  afterEach(() => {
    fetchMock.mockReset();
    vi.unstubAllGlobals();
  });

  it("sendet CSRF-Token nur bei zustandsändernden Anfragen", async () => {
    fetchMock.mockResolvedValue(json(200, { ok: true }));
    await api("/v1/me/prefs", { method: "PUT", body: { a: 1 } });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/v1/me/prefs");
    expect(init.headers["X-CSRF-Token"]).toBe("tok+1");
    expect(init.body).toBe('{"a":1}');
    await api("/v1/me/prefs");
    expect(fetchMock.mock.calls[1][1].headers["X-CSRF-Token"]).toBeUndefined();
  });

  it("wandelt Fehlerkörper in ApiError", async () => {
    fetchMock.mockResolvedValue(json(422, { error: { code: "ungueltig", message: "Feld fehlt", details: { f: "x" } } }));
    const err = (await api("/v1/x").catch((e) => e)) as ApiError;
    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(422);
    expect(err.code).toBe("ungueltig");
    expect(errorMessage(err)).toContain("Feld fehlt");
  });

  it("Netzwerkfehler → Status 0", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    const err = (await api("/v1/x").catch((e) => e)) as ApiError;
    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(0);
  });

  it("204 ergibt undefined, Text-Antwort wird als Text geliefert", async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    expect(await api("/v1/x", { method: "DELETE" })).toBeUndefined();
    fetchMock.mockResolvedValueOnce(new Response("a;b\n1;2", { status: 200, headers: { "content-type": "text/csv" } }));
    expect(await api("/v1/export")).toBe("a;b\n1;2");
  });
});
