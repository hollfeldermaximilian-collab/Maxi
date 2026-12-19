import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { credibilityLabelFor, CredibilityBadge } from "./CredibilityBadge";
import { sortRows, type Column } from "./DataTable";
import { credibilitySummary, SourceList, type Source } from "./SourceList";

// Synthetische Testdaten.
const sources: Source[] = [
  { label: "Quelle A", url: "https://example.org/a", as_of: "2026-12-18T10:00:00Z", credibility: 85 },
  { label: "Quelle B", credibility: 20, kind: "meinung" },
  { label: "Quelle C" },
];

function wrap(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

describe("CredibilityBadge", () => {
  it("Schwellen", () => {
    expect(credibilityLabelFor(null)).toBe("unbekannt");
    expect(credibilityLabelFor(70)).toBe("hoch");
    expect(credibilityLabelFor(40)).toBe("mittel");
    expect(credibilityLabelFor(39.9)).toBe("niedrig");
  });
  it("zeigt Text, nicht nur Farbe, und den Hinweis", () => {
    render(<CredibilityBadge score={72} />);
    const el = screen.getByLabelText(/Seriosität hoch 72\/100/);
    expect(el.getAttribute("title")).toContain("Seriosität ist eine Einordnung, kein Wahrheitsurteil");
    expect(el.textContent).toContain("Seriosität hoch");
  });
});

describe("SourceList (Quellen auf Wunsch)", () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    localStorage.clear();
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => {
    fetchMock.mockReset();
    vi.unstubAllGlobals();
  });

  it("standardmäßig ausgeblendet mit Seriositätsübersicht, per Klick aufklappbar", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ error: { code: "x", message: "nicht da" } }), { status: 404, headers: { "content-type": "application/json" } }));
    wrap(<SourceList sources={sources} />);
    const btn = await screen.findByRole("button", { name: "Quellen (3) anzeigen" });
    expect(btn.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("Quelle A")).toBeNull();
    expect(screen.getByLabelText("Seriosität der Quellen").textContent).toContain("Seriosität hoch");
    fireEvent.click(btn);
    expect(screen.getByText("Quelle A")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Quellen ausblenden" }).getAttribute("aria-expanded")).toBe("true");
  });

  it("zeigt die Liste direkt, wenn sources.show = true", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ prefs: { sources: { show: true, min_credibility: 0 } } }), { status: 200, headers: { "content-type": "application/json" } }));
    wrap(<SourceList sources={sources} />);
    await waitFor(() => expect(screen.getByText("Quelle A")).toBeTruthy());
    expect(screen.queryByRole("button", { name: /anzeigen/ })).toBeNull();
  });

  it("credibilitySummary zählt nur eingeordnete Quellen", () => {
    expect(credibilitySummary(sources)).toEqual([
      { label: "hoch", count: 1 },
      { label: "niedrig", count: 1 },
    ]);
  });
});

describe("sortRows", () => {
  type R = { n: string; v: number | null };
  const cols: Column<R>[] = [{ key: "v", header: "V", cell: (r) => r.v, sortValue: (r) => r.v }];
  const rows: R[] = [
    { n: "a", v: 2 },
    { n: "b", v: null },
    { n: "c", v: 5 },
  ];
  it("absteigend, null zuletzt", () => {
    expect(sortRows(rows, cols, { key: "v", dir: "desc" }).map((r) => r.n)).toEqual(["c", "a", "b"]);
    expect(sortRows(rows, cols, { key: "v", dir: "asc" }).map((r) => r.n)).toEqual(["a", "c", "b"]);
    expect(sortRows(rows, cols, null)).toBe(rows);
  });
});
