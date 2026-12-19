"use client";
import { RotateCw } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type ReactNode } from "react";

import { Button } from "@/components/ui/Button";
import { accessFor, allows, entryUrl, PRIVATE_SITE, viewerOf } from "@/lib/access";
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

function NotAvailable() {
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-24 text-center">
      <p className="num text-4xl font-semibold text-muted">404</p>
      <h1 className="text-base font-semibold">Seite nicht gefunden</h1>
      <p className="max-w-sm text-sm text-muted">Die angeforderte Seite existiert nicht oder wurde verschoben.</p>
      <Link href="/" className="text-sm text-accent underline-offset-2 hover:underline">
        Zur Übersicht
      </Link>
    </div>
  );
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
  const access = accessFor(pathname);
  const anonymous =
    (session.error instanceof ApiError && session.error.status === 401) || (info !== undefined && info !== null && !info.authenticated);
  // Private Seite: ohne Sitzung immer zum Börsenpass. Öffentlich: Besucher sehen öffentliche Seiten;
  // nur angefangene Zwei-Faktor-Anmeldungen und persönliche/Eigentümer-Seiten führen zur Anmeldung.
  const unauth = anonymous && (PRIVATE_SITE || access !== "public" || !!info?.mfa_required);
  useEffect(() => {
    if (!unauth) return;
    const here = pathname + (typeof window !== "undefined" ? window.location.search : "");
    router.replace(info?.mfa_required ? `/login?step=totp&next=${encodeURIComponent(here)}` : entryUrl(here));
  }, [unauth, info?.mfa_required, pathname, router]);

  const logout = useCallback(async () => {
    try {
      await api("/v1/auth/logout", { method: "POST" });
    } catch {
      /* Sitzung ggf. schon abgelaufen */
    }
    // Vollständiges Neuladen beabsichtigt: verwirft Abfrage-Cache und Live-Verbindung.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign("/");
  }, []);

  if (session.isPending || unauth) {
    return (
      <FullScreen>
        <Logo className="size-8 motion-safe:animate-pulse-soft" />
        <p className="text-sm text-muted" role="status">
          {unauth ? (PRIVATE_SITE ? "Weiter zum Börsenpass …" : "Weiterleitung zur Anmeldung …") : "Sitzung wird geprüft …"}
        </p>
      </FullScreen>
    );
  }
  if (session.isError && !info && !anonymous) {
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

  const sessionValue: SessionInfo = info ?? { authenticated: false, user: null };
  // Eigentümer-Bereiche sind für alle anderen unsichtbar (wie 404), persönliche brauchen ein Konto.
  const forbidden = !allows(viewerOf(sessionValue), access);

  return (
    <SessionContext.Provider value={sessionValue}>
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
            {forbidden ? <NotAvailable /> : children}
          </main>
        </div>
      </div>
      <MobileBottomBar onMore={() => setDrawerOpen(true)} />
      <MobileDrawer open={drawerOpen} onClose={() => setDrawerOpen(false)} />
      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} onLogout={logout} />
    </SessionContext.Provider>
  );
}
