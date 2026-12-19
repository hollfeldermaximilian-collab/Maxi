"use client";
/** Farbschema: dunkel (Standard), hell oder System. Gespeichert in localStorage (+ /v1/me/prefs). */
import { useCallback, useEffect } from "react";

import { useLocalStorage, writeLocal } from "./browser";
import { usePrefs } from "./prefs";

export type ThemePref = "dark" | "light" | "system";
export const THEME_KEY = "mi-theme";

/** Inline-Skript für <head>: setzt data-theme vor dem ersten Rendern (kein Flackern). */
export const THEME_INIT_SCRIPT = `(function(){try{var p=localStorage.getItem('${THEME_KEY}')||'dark';var t=p==='system'?(matchMedia('(prefers-color-scheme: light)').matches?'light':'dark'):p;document.documentElement.setAttribute('data-theme',t);}catch(e){document.documentElement.setAttribute('data-theme','dark');}})();`;

export function resolveTheme(p: ThemePref): "dark" | "light" {
  if (p === "system") {
    return typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
  }
  return p;
}

export function applyTheme(p: ThemePref) {
  if (typeof document === "undefined") return;
  document.documentElement.setAttribute("data-theme", resolveTheme(p));
  window.dispatchEvent(new CustomEvent("mi-theme-change"));
}

export function readThemePref(): ThemePref {
  if (typeof window === "undefined") return "dark";
  const v = window.localStorage.getItem(THEME_KEY);
  return v === "light" || v === "system" || v === "dark" ? v : "dark";
}

export function isThemePref(v: unknown): v is ThemePref {
  return v === "dark" || v === "light" || v === "system";
}

/** Übernimmt das serverseitig gespeicherte Farbschema (andere Geräte) in den lokalen Speicher. Einmal im Shell aufrufen. */
export function useThemeSync(): void {
  const { prefs, remote } = usePrefs();
  const server = prefs.theme;
  useEffect(() => {
    if (!remote || !isThemePref(server)) return;
    if (readThemePref() !== server) {
      writeLocal(THEME_KEY, server);
      applyTheme(server);
    }
  }, [remote, server]);
}

export function useThemePref(): [ThemePref, (p: ThemePref) => void] {
  const raw = useLocalStorage(THEME_KEY);
  const pref: ThemePref = isThemePref(raw) ? raw : "dark";
  const { setPref: savePref } = usePrefs();
  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: light)");
    const onChange = () => {
      if (readThemePref() === "system") applyTheme("system");
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  const set = useCallback((p: ThemePref) => {
    writeLocal(THEME_KEY, p);
    applyTheme(p);
    void savePref("theme", p);
  }, [savePref]);
  return [pref, set];
}

/** Liest eine CSS-Variable (z. B. für Canvas-Diagramme). */
export function cssVar(name: string, fallback = "#888"): string {
  if (typeof document === "undefined") return fallback;
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}
