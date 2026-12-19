/**
 * Hash-Router der Vorschau: "#/pfad?query". Ersetzt den Next.js-Router, damit die App als
 * statische Seite (ohne Server) in einem eingebetteten Rahmen läuft. Nur Fragment-Navigation,
 * keine History-API – die funktioniert in abgeschotteten Rahmen nicht zuverlässig.
 */
import { useSyncExternalStore } from "react";

export type Loc = { pathname: string; search: string };

function parse(): Loc {
  const h = decodeURI(window.location.hash.slice(1));
  const [p, q = ""] = (h || "/").split("?");
  return { pathname: p.startsWith("/") ? p.replace(/\/+$/, "") || "/" : "/", search: q };
}

let current = parse();
const subs = new Set<() => void>();
window.addEventListener("hashchange", () => {
  const prev = current.pathname;
  current = parse();
  if (current.pathname !== prev) window.scrollTo(0, 0);
  subs.forEach((f) => f());
});

export function getLoc(): Loc {
  return current;
}

export function useLoc(): Loc {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    getLoc,
    getLoc,
  );
}

/** Wandelt ein Next-href ("/x?y", "?y", URL-Objekt) in "/x?y" relativ zum aktuellen Ort. */
export function resolveHref(href: string | { pathname?: string; query?: Record<string, unknown> }): string | null {
  if (typeof href !== "string") {
    const sp = new URLSearchParams();
    for (const [k, v] of Object.entries(href.query ?? {})) if (v !== undefined && v !== null) sp.set(k, String(v));
    const q = sp.toString();
    return (href.pathname ?? current.pathname) + (q ? "?" + q : "");
  }
  if (/^[a-z]+:/i.test(href) || href.startsWith("//")) return null; // extern
  if (href.startsWith("#")) return null; // Sprungmarke
  const noFrag = href.split("#")[0];
  if (noFrag.startsWith("?")) return current.pathname + noFrag;
  return noFrag || "/";
}

export function navigate(href: string, replace = false): void {
  const to = resolveHref(href);
  if (to === null) {
    if (/^https?:/i.test(href)) window.open(href, "_blank", "noopener");
    return;
  }
  const target = "#" + to;
  if (window.location.hash === target) return;
  if (replace) window.location.replace(target);
  else window.location.hash = to;
}
