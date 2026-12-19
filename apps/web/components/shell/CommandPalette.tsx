"use client";
import { Command } from "cmdk";
import {
  Bell,
  BookOpen,
  Bot,
  LayoutGrid,
  LogIn,
  LogOut,
  Moon,
  Plus,
  Scale,
  Search,
  SlidersHorizontal,
  Sun,
  UserPlus,
  type LucideIcon,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import { useApi } from "@/lib/api";
import { cn } from "@/lib/cn";
import { useSourcePrefs } from "@/lib/prefs";
import { useViewer } from "@/lib/session";
import { useThemePref } from "@/lib/theme";
import type { SearchItem } from "@/lib/types/core";

import { navFor, SECONDARY, visibleNav } from "./nav";

const ASSET_LABELS: Record<string, string> = {
  stock: "Aktie",
  etf: "ETF",
  fund: "Fonds",
  index: "Index",
  crypto: "Krypto",
  commodity: "Rohstoff",
  fx: "Devisen",
  bond: "Anleihe",
  rate: "Zins",
  volatility: "Volatilität",
};

export function normalize(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ß/g, "ss")
    // „ae/oe/ue“ wie Umlaute behandeln (beide Seiten gleich normalisiert → „maerkte“ findet „Märkte“)
    .replace(/ae/g, "a")
    .replace(/oe/g, "o")
    .replace(/ue/g, "u")
    .trim();
}

export function matches(query: string, ...fields: (string | undefined)[]): boolean {
  const q = normalize(query);
  if (!q) return true;
  const hay = normalize(fields.filter(Boolean).join(" "));
  return q.split(/\s+/).every((part) => hay.includes(part));
}

function useDebounced<T>(v: T, ms: number): T {
  const [d, setD] = useState(v);
  useEffect(() => {
    const t = setTimeout(() => setD(v), ms);
    return () => clearTimeout(t);
  }, [v, ms]);
  return d;
}

type Action = { id: string; label: string; icon: LucideIcon; keywords?: string; run: () => void; shortcut?: string };

export function CommandPalette({ open, onOpenChange, onLogout }: { open: boolean; onOpenChange: (o: boolean) => void; onLogout: () => void }) {
  const router = useRouter();
  const viewer = useViewer();
  const [query, setQuery] = useState("");
  const q = useDebounced(query.trim(), 180);
  const { showSources, setShowSources } = useSourcePrefs();
  const [theme, setTheme] = useThemePref();

  // Suchtext beim Schließen verwerfen (abgeleiteter Zustand statt Effekt)
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (!open) setQuery("");
  }

  const search = useApi<{ items: SearchItem[] } | SearchItem[]>(open && q.length >= 1 ? "/v1/search" : null, { query: { q, limit: 8 } });
  const results: SearchItem[] = useMemo(() => {
    const d = search.data;
    if (!d || !q) return [];
    return Array.isArray(d) ? d : (d.items ?? []);
  }, [search.data, q]);

  const go = (href: string) => {
    onOpenChange(false);
    router.push(href);
  };

  const personal: Action[] =
    viewer === "besucher"
      ? [
          { id: "login", label: "Anmelden", icon: LogIn, keywords: "login einloggen konto", run: () => go("/login") },
          { id: "register", label: "Registrieren", icon: UserPlus, keywords: "konto erstellen anmelden neu", run: () => go("/registrieren") },
        ]
      : [
          { id: "tx", label: "Transaktion erfassen", icon: Plus, keywords: "kauf verkauf buchung portfolio", run: () => go("/portfolio?neu=transaktion") },
          { id: "alert", label: "Alarm anlegen", icon: Bell, keywords: "alert kursalarm regel", run: () => go("/alerts?neu=regel") },
        ];
  const actions: Action[] = [
    ...personal,
    { id: "compare", label: "Instrumente vergleichen", icon: Scale, keywords: "vergleich", run: () => go("/vergleich") },
    { id: "screener", label: "Screener öffnen", icon: SlidersHorizontal, keywords: "filter", run: () => go("/screener") },
    {
      id: "sources",
      label: showSources ? "Quellen ausblenden" : "Quellen einblenden",
      icon: BookOpen,
      keywords: "quellen belege evidenz anzeigen",
      run: () => {
        setShowSources(!showSources);
        onOpenChange(false);
      },
    },
    {
      id: "theme",
      label: theme === "light" ? "Dunkles Farbschema" : "Helles Farbschema",
      icon: theme === "light" ? Moon : Sun,
      keywords: "theme farbe hell dunkel modus",
      run: () => {
        setTheme(theme === "light" ? "dark" : "light");
        onOpenChange(false);
      },
    },
    ...(viewer === "besucher"
      ? []
      : [
          { id: "layout", label: "Übersicht anpassen", icon: LayoutGrid, keywords: "dashboard module anordnen", run: () => go("/?anpassen=1") },
          {
            id: "logout",
            label: "Abmelden",
            icon: LogOut,
            keywords: "logout",
            run: () => {
              onOpenChange(false);
              onLogout();
            },
          },
        ]),
  ];

  const navItems = [...navFor(viewer), ...visibleNav(SECONDARY, viewer)].filter((n) => matches(query, n.label, n.keywords));
  const actionItems = actions.filter((a) => matches(query, a.label, a.keywords));

  return (
    <Command.Dialog
      open={open}
      onOpenChange={onOpenChange}
      label="Suche und Befehle"
      shouldFilter={false}
      loop
      overlayClassName="fixed inset-0 z-50 bg-overlay motion-safe:animate-fade-in"
      contentClassName="fixed left-1/2 top-[12vh] z-50 w-[calc(100vw-1.5rem)] max-w-xl -translate-x-1/2 overflow-hidden rounded-lg border border-line bg-bg text-fg shadow-2xl motion-safe:animate-slide-in"
    >
      <div className="flex items-center gap-2 border-b border-line px-3">
        <Search className="size-4 shrink-0 text-muted" aria-hidden />
        <Command.Input
          value={query}
          onValueChange={setQuery}
          placeholder="Ticker, ISIN, Name, Seite oder Aktion …"
          className="h-12 w-full bg-transparent text-sm outline-none placeholder:text-faint"
          aria-label="Suchbegriff"
        />
        <kbd className="hidden shrink-0 rounded border border-line px-1.5 text-[10px] text-muted sm:inline">Esc</kbd>
      </div>
      <Command.List className="max-h-[60vh] overflow-y-auto p-1.5">
        {q && search.isFetching && !results.length ? <Command.Loading>
            <div className="px-2 py-2 text-xs text-muted">Suche …</div>
          </Command.Loading> : null}
        <Command.Empty className="px-2 py-6 text-center text-sm text-muted">
          {search.isError ? "Suche derzeit nicht verfügbar." : "Keine Treffer."}
        </Command.Empty>

        {results.length ? (
          <Command.Group heading="Instrumente" className={groupCls}>
            {results.map((r) => (
              <Command.Item key={`i-${r.id}`} value={`instrument-${r.id}`} onSelect={() => go(`/instrumente/${r.id}`)} className={itemCls}>
                <span className="w-20 shrink-0 truncate font-medium">{r.ticker}</span>
                <span className="min-w-0 flex-1 truncate text-muted">{r.name}</span>
                <span className="hidden shrink-0 text-[11px] text-faint sm:inline">
                  {[ASSET_LABELS[r.asset_class] ?? r.asset_class, r.isin, r.mic].filter(Boolean).join(" · ")}
                </span>
              </Command.Item>
            ))}
          </Command.Group>
        ) : null}

        {query.trim().length >= 3 && viewer === "owner" ? (
          <Command.Group heading="Assistent" className={groupCls}>
            <Command.Item value="ask-assistant" onSelect={() => go(`/assistent?q=${encodeURIComponent(query.trim())}`)} className={itemCls}>
              <Bot className="size-4 text-muted" aria-hidden />
              <span className="truncate">„{query.trim()}“ den Assistenten fragen</span>
            </Command.Item>
          </Command.Group>
        ) : null}

        {actionItems.length ? (
          <Command.Group heading="Aktionen" className={groupCls}>
            {actionItems.map((a) => (
              <Command.Item key={a.id} value={`action-${a.id}`} onSelect={a.run} className={itemCls}>
                <a.icon className="size-4 text-muted" aria-hidden />
                <span>{a.label}</span>
              </Command.Item>
            ))}
          </Command.Group>
        ) : null}

        {navItems.length ? (
          <Command.Group heading="Navigation" className={groupCls}>
            {navItems.map((n) => (
              <Command.Item key={n.href} value={`nav-${n.href}`} onSelect={() => go(n.href)} className={itemCls}>
                <n.icon className="size-4 text-muted" aria-hidden />
                <span>{n.label}</span>
              </Command.Item>
            ))}
          </Command.Group>
        ) : null}
      </Command.List>
      <div className="flex items-center justify-between gap-3 border-t border-line px-3 py-2 text-[11px] text-faint">
        <span>↑↓ wählen · ↵ öffnen</span>
        <span className="hidden sm:inline">
          <kbd className="rounded border border-line px-1">⌘</kbd>/<kbd className="rounded border border-line px-1">Strg</kbd>+
          <kbd className="rounded border border-line px-1">K</kbd>
        </span>
      </div>
    </Command.Dialog>
  );
}

const groupCls = cn(
  "[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:pt-2 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-faint",
);
const itemCls = cn(
  "flex h-9 cursor-pointer select-none items-center gap-2.5 rounded-md px-2 text-sm text-fg",
  "data-[selected=true]:bg-surface-2 data-[disabled=true]:opacity-50",
);
