import { describe, expect, it } from "vitest";

import { ageSeconds, effectiveFreshness, flashOf, fmtAgo } from "./live";
import type { Freshness } from "./types/core";

// Synthetische Testdaten – keine Marktdaten.
const T0 = Date.parse("2026-12-16T10:30:00Z");
function f(status: Freshness["status"], delay = 0): Freshness {
  return {
    status,
    label: status,
    provider: "twelvedata",
    license: "commercial",
    event_time: "2026-12-16T10:30:00Z",
    received_at: "2026-12-16T10:30:00Z",
    delay_minutes: delay,
    age_seconds: 0,
    unofficial: false,
    market_state: "open",
  };
}

describe("effectiveFreshness", () => {
  it("lässt Live im Browser altern: live → verzögert → veraltet", () => {
    expect(effectiveFreshness(f("live"), T0 + 30_000)?.status).toBe("live");
    expect(effectiveFreshness(f("live"), T0 + 30_000)?.age_seconds).toBe(30);
    const delayed = effectiveFreshness(f("live"), T0 + 121_000);
    expect(delayed?.status).toBe("verzoegert");
    expect(delayed?.label).toBe("Verzögert");
    expect(effectiveFreshness(f("live"), T0 + 601_000)?.status).toBe("veraltet");
  });
  it("berücksichtigt die Verzögerung lt. Entitlement", () => {
    expect(effectiveFreshness(f("verzoegert", 15), T0 + 24 * 60_000)?.status).toBe("verzoegert");
    expect(effectiveFreshness(f("verzoegert", 15), T0 + 26 * 60_000)?.status).toBe("veraltet");
  });
  it("ändert Schlusskurs, Demo, fehlende Quelle/Lizenz nicht", () => {
    for (const s of ["schluss", "demo", "nicht_lizenziert"] as const) {
      expect(effectiveFreshness(f(s), T0 + 86_400_000)?.status).toBe(s);
    }
    expect(effectiveFreshness(null, T0)).toBeNull();
    expect(effectiveFreshness({ ...f("live"), event_time: null }, T0)?.status).toBe("live");
  });
  it("gibt dasselbe Objekt zurück, wenn sich nichts ändert", () => {
    const x = f("live");
    expect(effectiveFreshness(x, T0)).toBe(x);
  });
});

describe("Hilfen", () => {
  it("fmtAgo", () => {
    expect(fmtAgo(3)).toBe("vor 3 s");
    expect(fmtAgo(125)).toBe("vor 2 Min.");
    expect(fmtAgo(7300)).toBe("vor 2 Std.");
    expect(fmtAgo(null)).toBe("");
  });
  it("ageSeconds und flashOf", () => {
    expect(ageSeconds("2026-12-16T10:30:00Z", T0 + 5_500)).toBe(5);
    expect(ageSeconds("kaputt", T0)).toBeNull();
    expect(flashOf(1, 2)).toBe("up");
    expect(flashOf(2, 1)).toBe("down");
    expect(flashOf(1, 1)).toBeNull();
    expect(flashOf(null, 1)).toBeNull();
  });
});
