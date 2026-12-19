/**
 * Zugriffsstufen der Seiten (gespiegelt aus dem Backend, docs/KONTEN.md).
 * - "public": Besucher ohne Konto (nur lesen)
 * - "user":   angemeldete Nutzer (eigene Watchlists, Portfolio, Alarme, Einstellungen)
 * - "owner":  nur Eigentümer/Admin (Ideen, Top 10, KI, Berichte, Strategien, Admin)
 *
 * Reines Modul ohne React/Icons – wird auch von proxy.ts genutzt. Die eigentliche Prüfung macht
 * jede API-Route serverseitig; das hier steuert nur Navigation und Weiterleitungen.
 */
export type Access = "public" | "user" | "owner";
export type Viewer = "besucher" | "user" | "owner";

/** Persönliche Bereiche (Anmeldung nötig). */
export const USER_PATHS = ["/watchlists", "/portfolio", "/alerts", "/einstellungen"] as const;
/** Nur Eigentümer/Admin – für alle anderen unsichtbar (404). */
export const OWNER_PATHS = ["/ideen", "/ki-analysen", "/assistent", "/berichte", "/strategien", "/admin"] as const;

function under(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(prefix + "/");
}

export function accessFor(pathname: string): Access {
  if (OWNER_PATHS.some((p) => under(pathname, p))) return "owner";
  if (USER_PATHS.some((p) => under(pathname, p))) return "user";
  return "public";
}

type MinimalSession = { authenticated?: boolean; user?: { role?: string } | null } | null | undefined;

export function viewerOf(s: MinimalSession): Viewer {
  if (!s?.authenticated || !s.user) return "besucher";
  return s.user.role === "owner" || s.user.role === "admin" ? "owner" : "user";
}

export function allows(viewer: Viewer, access: Access): boolean {
  if (access === "public") return true;
  if (access === "user") return viewer !== "besucher";
  return viewer === "owner";
}
