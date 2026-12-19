import { expect, test } from "@playwright/test";

import { mockApi } from "./mock";

test.describe("Web-Shell", () => {
  test("ohne Sitzungs-Cookie → Börsenpass (private Seite)", async ({ page }) => {
    await page.goto("/portfolio");
    await expect(page).toHaveURL(/\/zugang\?next=%2Fportfolio/);
    await expect(page.getByRole("heading", { name: "Börsenpass" })).toBeVisible();
    // kein Benutzername/Passwort für Gäste
    await expect(page.getByLabel("Benutzername")).toHaveCount(0);
  });

  test("Inhaber-Anmeldung bleibt unter /login erreichbar", async ({ page }) => {
    await page.goto("/login");
    await expect(page.getByLabel("Benutzername")).toBeVisible();
  });

  test("Übersicht mit Navigation, Demo-Hinweis und Seitentitel", async ({ page, baseURL }) => {
    await mockApi(page, baseURL as string);
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1, name: "Übersicht" })).toBeVisible();
    await expect(page.getByText("Demo-Daten – synthetisch", { exact: false })).toBeVisible();
    const width = page.viewportSize()?.width ?? 1440;
    if (width >= 768) {
      const nav = page.getByRole("complementary", { name: "Hauptnavigation" }).getByRole("navigation", { name: "Bereiche" });
      await expect(nav.getByRole("link")).toHaveCount(21); // 18 Bereiche + Berichte, Vergleich, Rechtliches
      await expect(nav.getByRole("link", { name: "Einstellungen" })).toHaveCount(0); // nur im Profilmenü
    } else {
      await expect(page.getByRole("navigation", { name: "Schnellnavigation" })).toBeVisible();
      await page.getByRole("button", { name: "Mehr" }).click();
      await expect(page.getByRole("dialog", { name: "Navigation" }).getByRole("link", { name: "Nachrichten" })).toBeVisible();
    }
  });

  test("Befehlspalette: Strg+K, Instrumentensuche", async ({ page, baseURL }) => {
    await mockApi(page, baseURL as string);
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.keyboard.press("Control+k");
    const input = page.getByPlaceholder(/Seite oder Aktion/);
    await expect(input).toBeFocused();
    await input.fill("test");
    await expect(page.getByRole("option", { name: /TEST1/ })).toBeVisible();
    await page.getByRole("option", { name: /TEST1/ }).click();
    await expect(page).toHaveURL(/\/instrumente\/1$/);
  });

  test("Quellen-Schalter speichert die Einstellung", async ({ page, baseURL }) => {
    const state = await mockApi(page, baseURL as string);
    await page.goto("/");
    const toggle = page.getByRole("button", { name: /Quellen/ }).first();
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
    await expect.poll(() => (state.prefs.sources as { show?: boolean } | undefined)?.show).toBe(true);
  });
});
