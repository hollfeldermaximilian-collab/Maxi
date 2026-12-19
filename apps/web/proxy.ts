/**
 * UX-Weiterleitung (Next 16: `proxy.ts` ersetzt das veraltete `middleware.ts`).
 * Ohne Sitzungs-Cookie `mi_session` → /login?next=…  Das ist KEINE Sicherheitsgrenze:
 * jede API-Route prüft die Sitzung serverseitig; der Cookie-Inhalt wird hier nicht ausgewertet.
 */
import { NextResponse, type NextRequest } from "next/server";

export function proxy(request: NextRequest) {
  if (request.cookies.has("mi_session")) return NextResponse.next();
  const { pathname, search } = request.nextUrl;
  const url = request.nextUrl.clone();
  url.pathname = "/login";
  url.search = "";
  if (pathname !== "/") url.searchParams.set("next", pathname + search);
  return NextResponse.redirect(url);
}

export const config = {
  matcher: [
    // Alles außer API, Next-Interna, öffentliche Dateien, Anmeldung und Rechtstexte.
    "/((?!api/|_next/|login|rechtliches|robots\\.txt|sw\\.js|manifest\\.webmanifest|icon\\.svg|icon-maskable\\.svg|favicon\\.ico|.*\\.(?:png|jpg|jpeg|gif|svg|webp|ico|txt|xml|webmanifest|woff2?)$).*)",
  ],
};
