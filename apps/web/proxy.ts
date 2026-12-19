/**
 * UX-Weiterleitung (Next 16: `proxy.ts` ersetzt das veraltete `middleware.ts`).
 *
 * Private Seite (Standard): Ohne Sitzungs-Cookie `mi_session` führt jede Seite zum Börsenpass-Bildschirm
 * (/zugang?next=…) – nur Code-Bildschirm, Inhaber-Anmeldung und Rechtstexte sind frei.
 * Öffentliche Seite (NEXT_PUBLIC_PRIVATE_SITE=0): nur persönliche und Eigentümer-Seiten leiten zu /login.
 *
 * Das ist KEINE Sicherheitsgrenze: jede API-Route prüft Sitzung, Börsenpass und Rolle serverseitig;
 * der Cookie-Inhalt wird hier nicht ausgewertet.
 */
import { NextResponse, type NextRequest } from "next/server";

import { CODE_PATH, isOpenPath, PRIVATE_SITE } from "./lib/access";

export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  if (isOpenPath(pathname) || request.cookies.has("mi_session")) return NextResponse.next();
  const url = request.nextUrl.clone();
  url.pathname = PRIVATE_SITE ? CODE_PATH : "/login";
  url.search = "";
  if (pathname !== "/") url.searchParams.set("next", pathname + search);
  return NextResponse.redirect(url);
}

export const config = {
  // Alle Seiten außer Next-Interna, API (läuft über Caddy direkt zum Backend) und statischen Dateien
  matcher: ["/((?!_next/|api/|favicon|icon|apple-icon|manifest|robots|sitemap|sw\\.js|.*\\.(?:png|jpg|jpeg|svg|ico|webp|webmanifest|txt|xml|js|css|map|woff2?)$).*)"],
};
