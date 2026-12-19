import { describe, expect, it } from "vitest";

import { EMPTY_PREFS, isVisible, move, moveTo, orderedModules, sanitizePrefs, setSize, setVisible, sizeOf } from "./layout";
import type { DashboardModule } from "./types";

const C = () => null;
const mods: DashboardModule[] = [
  { id: "a", title: "A", description: "", size: "m", defaultEnabled: true, Component: C },
  { id: "b", title: "B", description: "", size: "s", defaultEnabled: true, Component: C },
  { id: "c", title: "C", description: "", size: "l", defaultEnabled: false, Component: C },
];

describe("Übersicht-Anordnung", () => {
  it("bereinigt ungültige Einstellungen", () => {
    expect(sanitizePrefs({ order: ["a", 3], sizes: { a: "riesig", b: "xl" }, hidden: "x" })).toEqual({ order: ["a"], hidden: [], shown: [], sizes: { b: "xl" } });
    expect(sanitizePrefs(null)).toEqual(EMPTY_PREFS);
  });
  it("hängt neue Module hinten an und ignoriert unbekannte IDs", () => {
    expect(orderedModules(mods, { ...EMPTY_PREFS, order: ["zz", "b"] }).map((m) => m.id)).toEqual(["b", "a", "c"]);
  });
  it("verschiebt per Tastatur und Drag&Drop", () => {
    const p1 = move(EMPTY_PREFS, mods, "b", -1);
    expect(p1.order).toEqual(["b", "a", "c"]);
    expect(move(p1, mods, "b", -1)).toBe(p1);
    expect(moveTo(EMPTY_PREFS, mods, "c", "a").order).toEqual(["c", "a", "b"]);
  });
  it("Sichtbarkeit inkl. standardmäßig ausgeblendeter Module", () => {
    expect(isVisible(mods[2], EMPTY_PREFS)).toBe(false);
    const p = setVisible(EMPTY_PREFS, "c", true);
    expect(isVisible(mods[2], p)).toBe(true);
    const h = setVisible(p, "a", false);
    expect(isVisible(mods[0], h)).toBe(false);
    expect(isVisible(mods[0], setVisible(h, "a", true))).toBe(true);
  });
  it("Größe", () => {
    expect(sizeOf(mods[0], EMPTY_PREFS)).toBe("m");
    expect(sizeOf(mods[0], setSize(EMPTY_PREFS, "a", "xl"))).toBe("xl");
  });
});
