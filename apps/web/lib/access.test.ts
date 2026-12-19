import { describe, expect, it } from "vitest";

import { mobilePrimary, navFor, NAV, visibleNav, SECONDARY, lockedForVisitor } from "@/components/shell/nav";
import { moduleAccess } from "@/components/dashboard/registry";

import { accessFor, allows, viewerOf } from "./access";

describe("Zugriffsstufen", () => {
  it("ordnet Seiten zu", () => {
    expect(accessFor("/")).toBe("public");
    expect(accessFor("/aktien")).toBe("public");
    expect(accessFor("/instrumente/5")).toBe("public");
    expect(accessFor("/screener")).toBe("public");
    expect(accessFor("/watchlists")).toBe("user");
    expect(accessFor("/portfolio/3")).toBe("user");
    expect(accessFor("/einstellungen")).toBe("user");
    expect(accessFor("/ideen")).toBe("owner");
    expect(accessFor("/ki-analysen")).toBe("owner");
    expect(accessFor("/admin")).toBe("owner");
    expect(accessFor("/ideenwerkstatt")).toBe("public");
  });
  it("leitet die Rolle aus der Sitzung ab", () => {
    expect(viewerOf(null)).toBe("besucher");
    expect(viewerOf({ authenticated: false, user: null })).toBe("besucher");
    expect(viewerOf({ authenticated: true, user: { role: "user" } })).toBe("user");
    expect(viewerOf({ authenticated: true, user: { role: "admin" } })).toBe("owner");
    expect(allows("user", "owner")).toBe(false);
    expect(allows("besucher", "user")).toBe(false);
    expect(allows("owner", "user")).toBe(true);
  });
  it("Navigation je Rolle: Eigentümer-Bereiche unsichtbar", () => {
    const visitor = navFor("besucher").map((n) => n.href);
    expect(visitor).not.toContain("/ideen");
    expect(visitor).not.toContain("/admin");
    expect(visitor).toContain("/maerkte");
    expect(visitor).toContain("/watchlists");
    expect(lockedForVisitor(NAV.find((n) => n.href === "/watchlists")!, "besucher")).toBe(true);
    expect(navFor("owner")).toHaveLength(NAV.length);
    expect(visibleNav(SECONDARY, "user").map((n) => n.href)).not.toContain("/berichte");
    expect(mobilePrimary("besucher")).not.toContain("/ideen");
    expect(mobilePrimary("besucher")).not.toContain("/portfolio");
    expect(mobilePrimary("owner")).toEqual(["/", "/maerkte", "/ideen", "/portfolio"]);
  });
  it("öffentliche Startseite ohne Top 10, Ideen und KI", () => {
    expect(moduleAccess("ranking.top10")).toBe("owner");
    expect(moduleAccess("ai.market")).toBe("owner");
    expect(moduleAccess("portfolio-uebersicht")).toBe("user");
    expect(moduleAccess("markets.indices")).toBe("public");
    expect(moduleAccess("unbekannt")).toBe("owner");
  });
});
