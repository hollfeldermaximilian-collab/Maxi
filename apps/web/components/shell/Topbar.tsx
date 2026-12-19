"use client";
import { Bell, Book, BookOpenCheck, ChevronDown, LogIn, LogOut, Menu, Monitor, Moon, Search, Settings, ShieldCheck, Sun, User } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { ApiError, useApi } from "@/lib/api";
import { useIsMac } from "@/lib/browser";
import { cn } from "@/lib/cn";
import { useSourcePrefs } from "@/lib/prefs";
import { isAdmin, isLoggedIn, useSession } from "@/lib/session";
import { useStream, useStreamStatus } from "@/lib/stream";
import { useThemePref, type ThemePref } from "@/lib/theme";

import { Logo } from "./Sidebar";

const iconBtn = "inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-muted transition-colors duration-150 hover:bg-surface-2 hover:text-fg";

export function StreamIndicator() {
  const s = useStreamStatus();
  const label =
    s === "verbunden"
      ? "Live-Verbindung aktiv"
      : s === "verbinde"
        ? "Verbinde …"
        : s === "pausiert"
          ? "Live-Verbindung pausiert (Tab im Hintergrund) – wird beim Zurückkehren nachgeholt"
          : "Live-Verbindung getrennt";
  return (
    <span className="inline-flex items-center gap-1.5 px-1 text-xs text-muted" title={label} role="status" aria-label={label}>
      <span
        aria-hidden
        className={cn(
          "inline-block size-2 rounded-full",
          s === "verbunden" && "bg-up",
          s === "verbinde" && "bg-warn motion-safe:animate-pulse-soft",
          (s === "getrennt" || s === "pausiert") && "border border-faint",
        )}
      />
      <span aria-hidden className="hidden xl:inline">
        {s === "verbunden" ? "Verbunden" : s === "verbinde" ? "Verbinde" : s === "pausiert" ? "Pausiert" : "Getrennt"}
      </span>
    </span>
  );
}

export function SourcesToggle() {
  const { showSources, setShowSources } = useSourcePrefs();
  return (
    <button
      type="button"
      onClick={() => setShowSources(!showSources)}
      aria-pressed={showSources}
      className={cn(iconBtn, showSources && "bg-surface-2 text-fg")}
      title={showSources ? "Quellen werden angezeigt – zum Ausblenden klicken" : "Quellen sind ausgeblendet – zum Anzeigen klicken"}
    >
      {/* Zustand per Symbol + Text, nicht nur Farbe */}
      {showSources ? <BookOpenCheck className="size-4" aria-hidden /> : <Book className="size-4" aria-hidden />}
      <span className="hidden text-xs lg:inline">Quellen {showSources ? "an" : "aus"}</span>
      <span className="sr-only lg:hidden">Quellen anzeigen</span>
    </button>
  );
}

export function AlertsBell() {
  const q = useApi<{ count: number }>("/v1/alerts/unread-count", { refetchInterval: 60_000 });
  useStream(["alerts"], () => {
    void q.refetch();
  });
  if (q.error instanceof ApiError && (q.error.status === 404 || q.error.status === 405)) return null;
  const n = q.data?.count ?? 0;
  return (
    <Link href="/alerts" className={cn(iconBtn, "relative")} aria-label={n ? `Alarme, ${n} ungelesen` : "Alarme"}>
      <Bell className="size-4" aria-hidden />
      {n > 0 ? (
        <span aria-hidden className="num absolute -right-0.5 -top-0.5 min-w-4 rounded-full bg-down px-1 text-center text-[10px] font-semibold leading-4 text-white">
          {n > 99 ? "99+" : n}
        </span>
      ) : null}
    </Link>
  );
}

const THEMES: { value: ThemePref; label: string; Icon: typeof Sun }[] = [
  { value: "dark", label: "Dunkel", Icon: Moon },
  { value: "light", label: "Hell", Icon: Sun },
  { value: "system", label: "System", Icon: Monitor },
];

export function ThemeToggle() {
  const [pref, setPref] = useThemePref();
  const idx = Math.max(0, THEMES.findIndex((t) => t.value === pref));
  const cur = THEMES[idx];
  const next = THEMES[(idx + 1) % THEMES.length];
  return (
    <button
      type="button"
      className={iconBtn}
      onClick={() => {
        setPref(next.value);
      }}
      aria-label={`Farbschema: ${cur.label}. Wechseln zu ${next.label}`}
      title={`Farbschema: ${cur.label}`}
    >
      <cur.Icon className="size-4" aria-hidden />
    </button>
  );
}

function UserMenu({ onLogout }: { onLogout: () => void }) {
  const session = useSession();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  return (
    <div ref={ref} className="relative">
      <button type="button" className={iconBtn} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <User className="size-4" aria-hidden />
        <span className="hidden max-w-28 truncate text-xs lg:inline">{session?.user?.display_name ?? session?.user?.username ?? "Konto"}</span>
        <ChevronDown className="size-3" aria-hidden />
      </button>
      {open ? (
        <div role="menu" className="absolute right-0 top-full z-50 mt-1 w-52 rounded-md border border-line bg-bg p-1 shadow-lg motion-safe:animate-fade-in">
          <div className="border-b border-line px-2 py-1.5 text-xs text-muted">
            Angemeldet als <span className="text-fg">{session?.user?.display_name ?? session?.user?.username ?? "–"}</span>
            {isAdmin(session) ? <span className="block text-faint">{session?.user?.role === "owner" ? "Eigentümer" : "Administrator"}</span> : null}
            {session?.user?.guest ? <span className="block text-faint">Gast mit Börsenpass</span> : null}
          </div>
          <Link role="menuitem" href="/einstellungen" onClick={() => setOpen(false)} className={menuItem}>
            <Settings className="size-4" aria-hidden /> Einstellungen
          </Link>
          {isAdmin(session) ? (
            <Link role="menuitem" href="/admin" onClick={() => setOpen(false)} className={menuItem}>
              <ShieldCheck className="size-4" aria-hidden /> Admin
            </Link>
          ) : null}
          <button
            role="menuitem"
            type="button"
            onClick={() => {
              setOpen(false);
              // Gäste: Der Börsenpass ist verbraucht – nach dem Abmelden braucht dieses Gerät einen neuen.
              if (
                session?.user?.guest &&
                !window.confirm("Wenn du dich abmeldest, kommst du nur mit einem neuen Börsenpass wieder hinein. Wirklich abmelden?")
              )
                return;
              onLogout();
            }}
            className={cn(menuItem, "w-full")}
          >
            <LogOut className="size-4" aria-hidden /> Abmelden
          </button>
        </div>
      ) : null}
    </div>
  );
}
const menuItem = "flex h-8 items-center gap-2 rounded px-2 text-sm text-fg hover:bg-surface-2";

/** Besucher: Anmelden / Registrieren (Rückkehr zur aktuellen Seite nach der Anmeldung). */
function VisitorActions() {
  const pathname = usePathname() ?? "/";
  const next = pathname === "/" ? "" : `?next=${encodeURIComponent(pathname)}`;
  return (
    <div className="ml-1 flex items-center gap-1">
      <Link href={`/login${next}`} className={cn(iconBtn, "text-fg")}>
        <LogIn className="size-4" aria-hidden />
        <span className="text-xs">Anmelden</span>
      </Link>
      <Link
        href="/registrieren"
        className="hidden h-8 items-center rounded-md border border-fg bg-fg px-2.5 text-xs font-medium text-bg transition-opacity duration-150 hover:opacity-90 sm:inline-flex"
      >
        Registrieren
      </Link>
    </div>
  );
}

export function Topbar({ onSearch, onMenu, onLogout }: { onSearch: () => void; onMenu: () => void; onLogout: () => void }) {
  const mac = useIsMac();
  const loggedIn = isLoggedIn(useSession());
  return (
    <header className="sticky top-0 z-30 flex h-12 items-center gap-2 border-b border-line bg-bg/95 px-3 backdrop-blur sm:px-4">
      <button type="button" onClick={onMenu} className={cn(iconBtn, "md:hidden")} aria-label="Navigation öffnen">
        <Menu className="size-4" aria-hidden />
      </button>
      <Link href="/" className="flex items-center gap-2 md:hidden" aria-label="Zur Übersicht">
        <Logo />
      </Link>
      <button
        type="button"
        onClick={onSearch}
        className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-md border border-line bg-surface px-2.5 text-sm text-faint transition-colors duration-150 hover:border-line-strong sm:max-w-md"
        aria-label="Suche öffnen (Strg+K)"
      >
        <Search className="size-4 shrink-0" aria-hidden />
        <span className="truncate">Suche: Ticker, ISIN, Seite …</span>
        <kbd className="ml-auto hidden shrink-0 rounded border border-line px-1.5 text-[10px] text-muted sm:inline">{mac ? "⌘K" : "Strg K"}</kbd>
      </button>
      <div className="ml-auto flex items-center gap-0.5">
        <StreamIndicator />
        <SourcesToggle />
        {loggedIn ? <AlertsBell /> : null}
        <ThemeToggle />
        {loggedIn ? <UserMenu onLogout={onLogout} /> : <VisitorActions />}
      </div>
    </header>
  );
}
