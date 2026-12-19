"use client";
import { Lock, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { cn } from "@/lib/cn";
import { useViewer } from "@/lib/session";

import { isActive, lockedForVisitor, navFor, SECONDARY, visibleNav, type NavItem } from "./nav";

function NavLink({ item, collapsed, locked = false, onNavigate }: { item: NavItem; collapsed: boolean; locked?: boolean; onNavigate?: () => void }) {
  const pathname = usePathname() ?? "/";
  const active = isActive(pathname, item.href);
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      title={locked ? `${item.label} – Anmeldung erforderlich` : collapsed ? item.label : undefined}
      className={cn(
        "group relative flex h-8 items-center gap-2.5 rounded-md px-2.5 text-sm transition-colors duration-150",
        active ? "bg-surface-2 text-fg" : "text-muted hover:bg-surface hover:text-fg",
        collapsed && "justify-center px-0",
      )}
    >
      {active ? <span aria-hidden className="absolute inset-y-1.5 left-0 w-0.5 rounded-full bg-accent" /> : null}
      <Icon className="size-4 shrink-0" aria-hidden />
      {collapsed ? <span className="sr-only">{item.label}</span> : <span className="truncate">{item.label}</span>}
      {locked ? (
        <>
          {collapsed ? null : <Lock className="ml-auto size-3 shrink-0 text-faint" aria-hidden />}
          <span className="sr-only"> (Anmeldung erforderlich)</span>
        </>
      ) : null}
    </Link>
  );
}

export function NavList({ collapsed = false, onNavigate }: { collapsed?: boolean; onNavigate?: () => void }) {
  const viewer = useViewer();
  const items = navFor(viewer);
  return (
    <>
      <ul className="flex flex-col gap-0.5">
        {items.map((n) => (
          <li key={n.href}>
            <NavLink item={n} collapsed={collapsed} locked={lockedForVisitor(n, viewer)} onNavigate={onNavigate} />
          </li>
        ))}
      </ul>
      <div className="my-3 border-t border-line" />
      <ul className="flex flex-col gap-0.5" aria-label="Weitere Seiten">
        {visibleNav(SECONDARY, viewer).map((n) => (
          <li key={n.href}>
            <NavLink item={n} collapsed={collapsed} onNavigate={onNavigate} />
          </li>
        ))}
      </ul>
    </>
  );
}

/** Desktop/Tablet-Seitenleiste (ab md sichtbar, einklappbar). */
export function Sidebar({ collapsed, onToggle }: { collapsed: boolean; onToggle: () => void }) {
  return (
    <aside
      className={cn(
        "sticky top-0 hidden h-dvh shrink-0 flex-col border-r border-line bg-bg md:flex",
        collapsed ? "w-14" : "w-56",
        "motion-safe:transition-[width] motion-safe:duration-200",
      )}
      aria-label="Hauptnavigation"
    >
      <div className={cn("flex h-12 items-center border-b border-line", collapsed ? "justify-center" : "justify-between px-3")}>
        {collapsed ? null : (
          <Link href="/" className="flex items-center gap-2 text-sm font-semibold tracking-tight">
            <Logo />
            Malin Paula Investieren
          </Link>
        )}
        <button
          type="button"
          onClick={onToggle}
          className="rounded p-1.5 text-muted hover:bg-surface-2 hover:text-fg"
          aria-label={collapsed ? "Navigation ausklappen" : "Navigation einklappen"}
          aria-expanded={!collapsed}
        >
          {collapsed ? <PanelLeftOpen className="size-4" aria-hidden /> : <PanelLeftClose className="size-4" aria-hidden />}
        </button>
      </div>
      <nav className="flex-1 overflow-y-auto px-2 py-3" aria-label="Bereiche">
        <NavList collapsed={collapsed} />
      </nav>
    </aside>
  );
}

export function Logo({ className }: { className?: string }) {
  // Wetterfahne: Mast, steigender Pfeil, Nabe
  return (
    <svg viewBox="0 0 24 24" className={cn("size-5", className)} aria-hidden>
      <rect x="1" y="1" width="22" height="22" rx="5" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <path d="M12 19V10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      <path d="M5.5 13 18 6.8" stroke="var(--mi-up)" strokeWidth="1.8" strokeLinecap="round" />
      <path d="M14.6 6.3 18 6.8 16.6 9.9" fill="none" stroke="var(--mi-up)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="12" cy="9.6" r="1.5" fill="currentColor" />
    </svg>
  );
}
