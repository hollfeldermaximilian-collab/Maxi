import { defineConfig, devices } from "@playwright/test";

/**
 * E2E gegen eine laufende Instanz: PLAYWRIGHT_BASE_URL (Standard http://127.0.0.1:3000).
 * Drei Breiten laut Spezifikation: 375 (Telefon), 768 (Tablet), 1440 (Desktop).
 */
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined;

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:3000",
    trace: "off",
    locale: "de-DE",
    timezoneId: "Europe/Berlin",
    launchOptions: executablePath ? { executablePath } : undefined,
  },
  projects: [
    { name: "telefon-375", use: { ...devices["Desktop Chrome"], viewport: { width: 375, height: 812 }, isMobile: false, hasTouch: true } },
    { name: "tablet-768", use: { ...devices["Desktop Chrome"], viewport: { width: 768, height: 1024 }, hasTouch: true } },
    { name: "desktop-1440", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } },
  ],
});
