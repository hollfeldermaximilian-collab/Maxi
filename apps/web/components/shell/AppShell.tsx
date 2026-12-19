"use client";
import { RotateCw } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type ReactNode } from "react";

import { Button } from "@/components/ui/Button";
import { api, ApiError, useApi } from "@/lib/api";
import { useLocalStorage, useMediaQuery, writeLocal } from "@/lib/browser";
import { SessionContext } from "@/lib/session";
import { useThemeSync } from "@/lib/theme";
import type { SessionInfo } from "@/lib/types/core";

import { GlobalBanners } from "./Banners";
import { CommandPalette } from "./CommandPalette";
import { MobileBottomBar, MobileDrawer } from "./MobileNav";
import { Logo, Sidebar } from "./Sidebar";
import { Topbar } from "./Topbar";

const COLLAPSE_KEY = "mi-sidebar-collapsed";

function FullScreen({ children }: { children: ReactNode }) {
  return <div className="flex min-h-dvh flex-col items-center justify-center gap-3 px-6 text-center">{children}</div>;
}

export function AppShell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname() ?? "/";
  const session = useApi<SessionInfo>("/v1/auth/session", { refetchInterval: 5 * 60_000 });
  useThemeSync();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  // Seitenleiste: gespeicherte Wahl, sonst auf Tablets eingeklappt
  const savedCollapsed = useLocalStorage(COLLAPSE_KEY);
  const narrow = useMediaQuery("(max-width: 1023px)");
  const collapsed = savedCollapsed !== null ? savedCollapsed === "1" : narrow;
  const toggleCollapsed = useCallback(() => writeLocal(COLLAPSE_KEY, collapsed ? "0" : "1"), [collapsed]);

  // CMD/STRG+K und "/" öffnen die Befehlspalette
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((o) => !o);
        return;
      }
      const t = e.target as HTMLElement | null;
      const typing = t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
      if (e.key === "/" && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        setPaletteOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const info = session.data;
  const unauth =
    (session.error instanceof ApiError && session.error.status === 401) || (info !== undefined && info !== null && !info.authenticated);
  useEffect(() => {
    if (!unauth) return;
    const next = encodeURIComponent(pathname + (typeof window !== "undefined" ? window.location.search : ""));
    router.replace(info?.mfa_required ? `/login?step=totp&next=${next}` : `/login?next=${next}`);
  }, [unauth, info?.mfa_required, pathname, router]);

  const logout = useCallback(async () => {
    try {
      await api("/v1/auth/logout", { method: "POST" });
    } catch {
      /* Sitzung ggf. schon abgelaufen */
    }
    // Vollständiges Neuladen beabsichtigt: verwirft Abfrage-Cache und Live-Verbindung.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign("/login");
  }, []);

  if (session.isPending || unauth) {
    return (
      <FullScreen>
        <Logo className="size-8 motion-safe:animate-pulse-soft" />
        <p className="text-sm text-muted" role="status">
          {unauth ? "Weiterleitung zur Anmeldung …" : "Sitzung wird geprüft …"}
        </p>
      </FullScreen>
    );
  }
  if (session.isError && !info) {
    const e = session.error;
    return (
      <FullScreen>
        <Logo className="size-8" />
        <h1 className="text-base font-semibold">Anmeldedienst nicht erreichbar</h1>
        <p className="max-w-md text-sm text-muted">
          {e instanceof ApiError && e.status === 0
            ? "Keine Verbindung zum Server. Prüfen Sie Netzwerk bzw. VPN."
            : `Die Sitzung konnte nicht geprüft werden (${e instanceof ApiError ? `${e.status} ${e.code}` : "Fehler"}).`}
        </p>
        <Button onClick={() => void session.refetch()}>
          <RotateCw aria-hidden /> Erneut versuchen
        </Button>
      </FullScreen>
    );
  }

  return (
    <SessionContext.Provider value={info ?? null}>
      <a
        href="#inhalt"
        className="sr-only-focusable fixed left-2 top-2 z-[60] rounded bg-fg px-3 py-1.5 text-sm text-bg"
      >
        Zum Inhalt springen
      </a>
      <div className="flex min-h-dvh">
        <Sidebar collapsed={collapsed} onToggle={toggleCollapsed} />
        <div className="flex min-w-0 flex-1 flex-col">
          <Topbar onSearch={() => setPaletteOpen(true)} onMenu={() => setDrawerOpen(true)} onLogout={logout} />
          <GlobalBanners />
          <main id="inhalt" tabIndex={-1} className="mx-auto w-full min-w-0 max-w-[1600px] flex-1 px-3 pb-24 pt-4 outline-none sm:px-6 sm:pt-6 md:pb-10">
            {children}
          </main>
        </div>
      </div>
      <MobileBottomBar onMore={() => setDrawerOpen(true)} />
      <MobileDrawer open={drawerOpen} onClose={() => setDrawerOpen(false)} />
      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} onLogout={logout} />
    </SessionContext.Provider>
  );
}
