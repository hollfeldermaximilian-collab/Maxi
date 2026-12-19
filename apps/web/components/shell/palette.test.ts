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
  it("Navigation hat 20 Einträge in Spezifikationsreihenfolge", () => {
    expect(NAV).toHaveLength(20);
    expect(NAV[0].label).toBe("Übersicht");
    expect(NAV[19].label).toBe("Admin");
  });
});
