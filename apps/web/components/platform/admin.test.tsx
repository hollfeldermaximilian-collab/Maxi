import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AdminReconcile, ReconcileFindingsTable, type ReconcileFinding, type ReconcileView } from "./AdminControl";

// Synthetische Testdaten (Form wie GET /v1/admin/reconcile).
const finding: ReconcileFinding = {
  id: 1,
  check: "quelle_devisen_ezb",
  check_label: "Devisenkurs zum Fixing vs. EZB-Referenzkurs",
  external: true,
  ticker: "TESTFX",
  severity: "warnung",
  source_a: "Kerzen 15 min",
  value_a: 1.2,
  source_b: "EZB-Referenzkurs",
  value_b: 1.19,
  diff_abs: 0.01,
  diff_rel: 0.0084,
  tolerance: 0.001,
  as_of: "2026-12-18T13:15:00Z",
  message: "3 Fixings verglichen",
};

const view: ReconcileView = {
  generated_at: "2026-12-19T13:30:00Z",
  run: {
    id: 7,
    started_at: "2026-12-19T13:00:00Z",
    finished_at: "2026-12-19T13:01:00Z",
    trigger: "stuendlich",
    status: "abweichungen",
    checks: 10,
    ok: 8,
    notices: 1,
    warnings: 1,
    errors: 0,
    skipped: 3,
    summary: { instrumente: 2, pruefungen: { quelle_devisen_ezb: { ok: 0, warnung: 1, quellen: ["ecb"] } } },
  },
  runs: [],
  findings: [finding],
  finding_counts: { warnung: 1 },
  checks: [{ key: "quelle_devisen_ezb", label: "Devisenkurs zum Fixing vs. EZB-Referenzkurs", external: true }],
  schedule: [{ job: "data.reconcile", label: "stündlich" }],
};

function wrap(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

describe("Admin › Datenabgleich (nur lesend)", () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => {
    fetchMock.mockReset();
    vi.unstubAllGlobals();
  });

  it("Befundtabelle zeigt Quelle A, Quelle B, Differenz und Bewertung", () => {
    render(<ReconcileFindingsTable rows={[finding]} />);
    expect(screen.getAllByText("TESTFX").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Warnung").length).toBeGreaterThan(0);
    expect(screen.getAllByText(/EZB-Referenzkurs/).length).toBeGreaterThan(0);
  });

  it("lädt den letzten Lauf ausschließlich per GET", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify(view), { status: 200, headers: { "content-type": "application/json" } }));
    wrap(<AdminReconcile />);
    await waitFor(() => expect(screen.getByText("Abweichungen")).toBeTruthy());
    expect(screen.getAllByText("TESTFX").length).toBeGreaterThan(0);
    for (const [url, init] of fetchMock.mock.calls) {
      expect(String(url)).toContain("/v1/admin/reconcile");
      expect((init as RequestInit | undefined)?.method ?? "GET").toBe("GET");
    }
    expect(screen.queryByRole("button", { name: /zurücksetzen|wiederholen|ausführen|übernehmen|verwerfen/i })).toBeNull();
  });

  it("ohne Lauf: Hinweis auf den Zeitplan", async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ ...view, run: null, findings: [] }), { status: 200, headers: { "content-type": "application/json" } }),
    );
    wrap(<AdminReconcile />);
    await waitFor(() => expect(screen.getByText("Noch kein Abgleich gelaufen")).toBeTruthy());
  });
});
