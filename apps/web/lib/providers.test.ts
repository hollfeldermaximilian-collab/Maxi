import { describe, expect, it } from "vitest";

import { providerName, qualityFlagLabels } from "./providers";

describe("providers", () => {
  it("zeigt Yahoo ohne Zusatz an", () => {
    expect(providerName("yahoo_public")).toBe("Yahoo Finance");
    expect(providerName(null)).toBeNull();
  });

  it("macht Datenhinweise lesbar und blendet interne Kennzeichen aus", () => {
    expect(qualityFlagLabels(["inoffiziell", "market_cap_anbieter"])).toEqual([]);
    expect(qualityFlagLabels(["inoffiziell", "untereinheit_umgerechnet", "konflikt:fmp"])).toEqual([
      "in Hauptwährung umgerechnet",
      "Quellen weichen voneinander ab",
    ]);
    expect(qualityFlagLabels(["neues_flag"])).toEqual(["neues flag"]);
    expect(qualityFlagLabels(undefined)).toEqual([]);
  });
});
