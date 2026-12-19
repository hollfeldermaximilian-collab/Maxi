"use client";
/** Sitzungsinformation (GET /v1/auth/session) – von der Shell geladen, für alle Seiten lesbar.
 * Besucher ohne Konto erhalten `authenticated: false` und `user: null`. */
import { createContext, useContext } from "react";

import { viewerOf, type Viewer } from "./access";
import type { SessionInfo } from "./types/core";

export const SessionContext = createContext<SessionInfo | null>(null);

/** Aktuelle Sitzung (innerhalb von app/(app)/ gesetzt; bei Besuchern ohne Nutzer). */
export function useSession(): SessionInfo | null {
  return useContext(SessionContext);
}

export function isAdmin(s: SessionInfo | null): boolean {
  return !!s?.authenticated && (s?.user?.role === "owner" || s?.user?.role === "admin");
}

export function isLoggedIn(s: SessionInfo | null): boolean {
  return !!s?.authenticated && !!s.user;
}

/** Besucher, Nutzer oder Eigentümer/Admin. */
export function useViewer(): Viewer {
  return viewerOf(useContext(SessionContext));
}

/** Nutzer, die noch nicht bestätigt haben, dürfen lesen, aber nichts speichern. */
export function needsVerification(s: SessionInfo | null): boolean {
  return isLoggedIn(s) && s?.user?.email_verified === false;
}
