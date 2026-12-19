/**
 * E2E gegen eine echte Instanz (API + Worker + Web), ohne Attrappen.
 *
 * Voraussetzungen (siehe docs/TESTBERICHT.md und .github/workflows/ci.yml):
 *   E2E_USERNAME / E2E_PASSWORD  – Owner, angelegt mit `python -m mi_api.cli create-owner`
 *   API mit REQUIRE_2FA=false    – nur für diesen Testlauf; die 2FA-Abläufe prüfen die API-Integrationstests
 *   E2E_SCREENSHOTS=<Verzeichnis> – optional: ganzseitige Screenshots je Seite und Breite
 *
 * Geprüft wird je Seite und Breite (375/768/1440): Überschrift sichtbar, keine 5xx-Antwort
 * der API, kein „Laden fehlgeschlagen“ und kein waagerechtes Überlaufen der Seite.
 */
import { mkdirSync } from "node:fs";
import path from "node:path";

import { expect, test, type BrowserContext, type Page } from "@playwright/test";

const USER = process.env.E2E_USERNAME;
const PASS = process.env.E2E_PASSWORD;
const SHOTS = process.env.E2E_SCREENSHOTS;

const PAGES: { path: string; name: string }[] = [
  { path: "/", name: "uebersicht" },
  { path: "/maerkte", name: "maerkte" },
  { path: "/aktien", name: "aktien" },
  { path: "/etfs", name: "etfs" },
  { path: "/krypto", name: "krypto" },
  { path: "/rohstoffe", name: "rohstoffe" },
  { path: "/devisen-anleihen", name: "devisen-anleihen" },
  { path: "/ki-analysen", name: "ki-analysen" },
  { path: "/ideen", name: "ideen" },
  { path: "/screener", name: "screener" },
  { path: "/wirtschaft", name: "wirtschaft" },
  { path: "/nachrichten", name: "nachrichten" },
  { path: "/kalender", name: "kalender" },
  { path: "/portfolio", name: "portfolio" },
  { path: "/watchlists", name: "watchlists" },
  { path: "/strategien", name: "strategien" },
  { path: "/assistent", name: "assistent" },
  { path: "/alerts", name: "alerts" },
  { path: "/einstellungen", name: "einstellungen" },
  { path: "/admin", name: "admin" },
  { path: "/berichte", name: "berichte" },
  { path: "/vergleich", name: "vergleich" },
];

test.describe("Echte Instanz", () => {
  test.skip(!USER || !PASS, "E2E_USERNAME/E2E_PASSWORD nicht gesetzt – nur Tests mit Attrappen");
  // Eine Anmeldung je Breite (die Login-Route ist auf 10 Versuche pro Minute begrenzt).
  test.describe.configure({ mode: "serial" });

  let context: BrowserContext;
  let page: Page;
  const serverErrors: string[] = [];

  test.beforeAll(async ({ browser }, testInfo) => {
    const u = testInfo.project.use;
    context = await browser.newContext({
      baseURL: u.baseURL,
      viewport: u.viewport,
      hasTouch: u.hasTouch,
      isMobile: u.isMobile,
      deviceScaleFactor: u.deviceScaleFactor,
      userAgent: u.userAgent,
      locale: u.locale,
      timezoneId: u.timezoneId,
    });
    page = await context.newPage();
    page.on("response", (r) => {
      if (r.url().includes("/api/") && r.status() >= 500) serverErrors.push(`${r.status()} ${r.url()}`);
    });
    await page.goto("/login");
    await page.getByLabel("Benutzername").fill(USER as string);
    await page.getByLabel("Passwort", { exact: true }).fill(PASS as string);
    await page.getByRole("button", { name: "Anmelden" }).click();
    await expect(page).not.toHaveURL(/\/login/, { timeout: 15_000 });
  });

  test.afterAll(async () => {
    await context?.close();
  });

  for (const p of PAGES) {
    test(`Seite ${p.path}`, async ({}, testInfo) => {
      serverErrors.length = 0;
      await page.goto(p.path);
      await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible({ timeout: 15_000 });
      // Abfragen sich setzen lassen; der Live-Stream hält eine Verbindung offen, daher kein „networkidle“.
      await page.waitForTimeout(1500);
      await expect(page.getByText("Laden fehlgeschlagen")).toHaveCount(0);
      expect(serverErrors, `API-Fehler auf ${p.path}`).toEqual([]);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow, `waagerechter Überlauf auf ${p.path}`).toBeLessThanOrEqual(1);
      if (SHOTS) {
        mkdirSync(SHOTS, { recursive: true });
        await page.screenshot({ path: path.join(SHOTS, `${testInfo.project.name}-${p.name}.png`), fullPage: true });
      }
    });
  }

  test("Detailseite eines Instruments (falls Instrumente vorhanden)", async ({}, testInfo) => {
    serverErrors.length = 0;
    await page.goto("/aktien");
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    const link = page.locator('main a[href^="/instrumente/"]').first();
    // Die Liste lädt nach der Überschrift; bis zu 15 s auf den ersten Eintrag warten.
    await link.waitFor({ timeout: 15_000 }).catch(() => undefined);
    test.skip((await link.count()) === 0, "Noch keine Instrumente in der Datenbank");
    await link.click();
    await expect(page).toHaveURL(/\/instrumente\/\d+/);
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible({ timeout: 15_000 });
    await page.waitForTimeout(1500);
    await expect(page.getByText("Laden fehlgeschlagen")).toHaveCount(0);
    expect(serverErrors).toEqual([]);
    if (SHOTS) {
      await page.screenshot({ path: path.join(SHOTS, `${testInfo.project.name}-instrument.png`), fullPage: true });
    }
  });
});
