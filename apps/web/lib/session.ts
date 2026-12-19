"use client";
/** Sitzungsinformation (GET /v1/auth/session) – von der Shell geladen, für alle Seiten lesbar. */
import { createContext, useContext } from "react";

import type { SessionInfo } from "./types/core";

export const SessionContext = createContext<SessionInfo | null>(null);

/** Aktuelle Sitzung (innerhalb von app/(app)/ immer gesetzt). */
export function useSession(): SessionInfo | null {
  return useContext(SessionContext);
}

export function isAdmin(s: SessionInfo | null): boolean {
  return s?.user?.role === "owner" || s?.user?.role === "admin";
}
