/**
 * UX-Weiterleitung (Next 16: `proxy.ts` ersetzt das veraltete `middleware.ts`).
 * Öffentliche Seiten sind frei. Persönliche und Eigentümer-Seiten leiten ohne Sitzungs-Cookie
 * `mi_session` zu /login?next=… weiter. Das ist KEINE Sicherheitsgrenze: jede API-Route prüft
 * Sitzung und Rolle serverseitig; der Cookie-Inhalt wird hier nicht ausgewertet.
 */
import { NextResponse, type NextRequest } from "next/server";

import { accessFor } from "./lib/access";

export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  if (accessFor(pathname) === "public" || request.cookies.has("mi_session")) return NextResponse.next();
  const url = request.nextUrl.clone();
  url.pathname = "/login";
  url.search = "";
  url.searchParams.set("next", pathname + search);
  return NextResponse.redirect(url);
}

export const config = {
  matcher: [
    "/watchlists/:path*",
    "/portfolio/:path*",
    "/alerts/:path*",
    "/einstellungen/:path*",
    "/ideen/:path*",
    "/ki-analysen/:path*",
    "/assistent/:path*",
    "/berichte/:path*",
    "/strategien/:path*",
    "/admin/:path*",
  ],
};
