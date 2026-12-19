"use client";
/**
 * Diagramm-Theme aus den Design-Token der Shell (CSS-Variablen bzw. Tailwind-Klassen
 * bg-bg, text-fg, text-up …). Reagiert auf Theme-Wechsel (Klasse/Attribut am <html>,
 * prefers-color-scheme). Ohne Token gelten die Pflichtenheft-Farben (Kap. 02).
 */
import { useSyncExternalStore } from "react";

import { mix, parseColor, relLuminance, toHex } from "./color";
import { CATEGORICAL, CORRELATION, SCATTER_GROUPS, type ChartMode } from "./palette";

export interface ChartTheme {
  mode: ChartMode;
  bg: string;
  surface: string;
  surface2: string;
  line: string;
  fg: string;
  muted: string;
  faint: string;
  up: string;
  down: string;
  accent: string;
  warn: string;
  /** Gitternetz (Haarlinie) und Achse/Grundlinie */
  grid: string;
  axis: string;
  /** Einzelserie: Linie / Flächen- und Balkenfüllung */
  primary: string;
  primarySoft: string;
  /** Mittelpunkt divergierender Skalen */
  neutral: string;
  categorical: readonly string[];
  scatter: readonly string[];
  corrNeg: string;
  corrPos: string;
  fontFamily: string;
}

type Base = Pick<ChartTheme, "bg" | "surface" | "surface2" | "line" | "fg" | "muted" | "faint" | "up" | "down" | "accent" | "warn">;

const FALLBACK: Record<ChartMode, Base> = {
  dark: {
    bg: "#090909", surface: "#111111", surface2: "#171717", line: "#262626", fg: "#f5f5f5", muted: "#a0a0a0",
    faint: "#6b6b6b", up: "#22c55e", down: "#ef4444", accent: "#3b82f6", warn: "#f59e0b",
  },
  light: {
    bg: "#ffffff", surface: "#fafafa", surface2: "#f4f4f5", line: "#e5e5e5", fg: "#0a0a0a", muted: "#525252",
    faint: "#8a8a8a", up: "#15803d", down: "#b91c1c", accent: "#2563eb", warn: "#b45309",
  },
};

const FONT = 'var(--font-geist-sans, "Geist"), system-ui, -apple-system, "Segoe UI", sans-serif';

export function buildTheme(mode: ChartMode, base: Partial<Base> = {}): ChartTheme {
  const b = { ...FALLBACK[mode], ...base };
  return {
    mode,
    ...b,
    grid: mode === "dark" ? mix(b.line, b.bg, 0.25) : mix(b.line, b.bg, 0.15),
    axis: mix(b.line, b.fg, mode === "dark" ? 0.18 : 0.22),
    primary: b.fg,
    primarySoft: mix(b.fg, b.bg, mode === "dark" ? 0.3 : 0.35),
    neutral: mode === "dark" ? mix(b.bg, b.fg, 0.16) : mix(b.bg, b.fg, 0.1),
    categorical: CATEGORICAL[mode],
    scatter: SCATTER_GROUPS[mode],
    corrNeg: CORRELATION[mode].neg,
    corrPos: CORRELATION[mode].pos,
    fontFamily: FONT,
  };
}

export const DEFAULT_THEME = buildTheme("dark");

// ------------------------------------------------------------------ Token lesen (nur Browser)
const TOKENS: { key: keyof Base; vars: string[]; cls: string; prop: "color" | "backgroundColor" | "borderTopColor" }[] = [
  { key: "bg", vars: ["--color-bg", "--bg"], cls: "bg-bg", prop: "backgroundColor" },
  { key: "surface", vars: ["--color-surface", "--surface"], cls: "bg-surface", prop: "backgroundColor" },
  { key: "surface2", vars: ["--color-surface-2", "--surface-2"], cls: "bg-surface-2", prop: "backgroundColor" },
  { key: "line", vars: ["--color-line", "--line"], cls: "border border-line", prop: "borderTopColor" },
  { key: "fg", vars: ["--color-fg", "--fg"], cls: "text-fg", prop: "color" },
  { key: "muted", vars: ["--color-muted", "--muted"], cls: "text-muted", prop: "color" },
  { key: "faint", vars: ["--color-faint", "--faint"], cls: "text-faint", prop: "color" },
  { key: "up", vars: ["--color-up", "--up"], cls: "text-up", prop: "color" },
  { key: "down", vars: ["--color-down", "--down"], cls: "text-down", prop: "color" },
  { key: "accent", vars: ["--color-accent", "--accent"], cls: "text-accent", prop: "color" },
  { key: "warn", vars: ["--color-warn", "--warn"], cls: "text-warn", prop: "color" },
];

const SENTINEL_TEXT = "rgb(1, 2, 3)";
const SENTINEL_BG = "rgba(0, 0, 0, 0)";
let probe: HTMLDivElement | null = null;
let ctx: CanvasRenderingContext2D | null = null;

/** Beliebige CSS-Farbe (auch oklch) → #rrggbb über ein 1-px-Canvas. */
function normalize(color: string): string | null {
  const direct = parseColor(color);
  if (direct) return toHex(direct);
  if (!ctx) {
    const c = document.createElement("canvas");
    c.width = c.height = 1;
    ctx = c.getContext("2d", { willReadFrequently: true });
  }
  if (!ctx) return null;
  ctx.clearRect(0, 0, 1, 1);
  ctx.fillStyle = "#010203";
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
  if (a === 0) return null;
  return toHex([r, g, b]);
}

function readBase(): Partial<Base> {
  const root = getComputedStyle(document.documentElement);
  const out: Partial<Base> = {};
  if (!probe) {
    probe = document.createElement("div");
    probe.setAttribute("aria-hidden", "true");
    probe.style.cssText = `position:absolute;width:0;height:0;overflow:hidden;visibility:hidden;pointer-events:none;color:${SENTINEL_TEXT};background:transparent`;
    for (const t of TOKENS) {
      const s = document.createElement("span");
      s.className = t.cls;
      s.dataset.token = t.key;
      probe.appendChild(s);
    }
    document.body.appendChild(probe);
  }
  for (const t of TOKENS) {
    let value: string | null = null;
    for (const v of t.vars) {
      const raw = root.getPropertyValue(v).trim();
      if (raw) {
        value = normalize(raw);
        if (value) break;
      }
    }
    if (!value) {
      const el = probe.querySelector<HTMLElement>(`[data-token="${t.key}"]`);
      if (el) {
        const cs = getComputedStyle(el)[t.prop];
        const missing = cs === SENTINEL_TEXT || cs === SENTINEL_BG || cs === "transparent";
        if (!missing) value = normalize(cs);
      }
    }
    if (value) out[t.key] = value;
  }
  return out;
}

function detectMode(base: Partial<Base>): ChartMode {
  const el = document.documentElement;
  if (el.classList.contains("light") || el.dataset.theme === "light") return "light";
  if (el.classList.contains("dark") || el.dataset.theme === "dark") return "dark";
  const bg = base.bg ?? normalize(getComputedStyle(document.body).backgroundColor);
  if (bg) return relLuminance(bg) > 0.4 ? "light" : "dark";
  return window.matchMedia?.("(prefers-color-scheme: light)").matches ? "light" : "dark";
}

export function readTheme(): ChartTheme {
  if (typeof window === "undefined") return DEFAULT_THEME;
  const base = readBase();
  const mode = detectMode(base);
  // Fehlende Token: Rückfall auf die Werte des erkannten Modus
  return buildTheme(mode, base);
}

// ------------------------------------------------------------------ Hook
let current: ChartTheme | null = null;
let signature = "";
const listeners = new Set<() => void>();
let observer: MutationObserver | null = null;
let media: MediaQueryList | null = null;
let scheduled: (() => void) | null = null;

function recompute() {
  const next = readTheme();
  const sig = JSON.stringify([next.mode, next.bg, next.fg, next.up, next.down, next.line, next.muted]);
  if (sig !== signature) {
    signature = sig;
    current = next;
    listeners.forEach((l) => l());
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (listeners.size === 1 && typeof window !== "undefined") {
    let raf = 0;
    const schedule = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(recompute);
    };
    observer = new MutationObserver(schedule);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "style", "data-theme"] });
    media = window.matchMedia?.("(prefers-color-scheme: light)") ?? null;
    media?.addEventListener("change", schedule);
    scheduled = schedule;
    // Stylesheets können nach dem ersten Rendern laden
    schedule();
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      observer?.disconnect();
      if (scheduled) media?.removeEventListener("change", scheduled);
      observer = null;
      scheduled = null;
    }
  };
}

function getSnapshot(): ChartTheme {
  if (!current) {
    current = readTheme();
    signature = JSON.stringify([current.mode, current.bg, current.fg, current.up, current.down, current.line, current.muted]);
  }
  return current;
}

export function useChartTheme(): ChartTheme {
  return useSyncExternalStore(subscribe, getSnapshot, () => DEFAULT_THEME);
}
