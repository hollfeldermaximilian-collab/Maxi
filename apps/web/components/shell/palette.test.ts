import { describe, expect, it } from "vitest";

import { NAV } from "./nav";
import { matches, normalize } from "./CommandPalette";

describe("Befehlspalette", () => {
  it("normalisiert Umlaute und ß", () => {
    expect(normalize("  Übersicht Straße ")).toBe("ubersicht strasse");
  });
  it("findet Mehrwort-Suchen", () => {
    expect(matches("ki ana", "KI-Analysen")).toBe(true);
    expect(matches("maerkte", "Märkte")).toBe(true);
    expect(matches("quelle", "Quellen ein-/ausblenden")).toBe(true);
    expect(matches("markte", "Märkte")).toBe(true);
    expect(matches("", "egal")).toBe(true);
  });
  it("Navigation hat 18 Einträge; Einstellungen und Admin nur im Profilmenü", () => {
    expect(NAV).toHaveLength(18);
    expect(NAV[0].label).toBe("Übersicht");
    expect(NAV[17].label).toBe("Alerts");
    expect(NAV.some((n) => n.href === "/einstellungen" || n.href === "/admin")).toBe(false);
  });
});
