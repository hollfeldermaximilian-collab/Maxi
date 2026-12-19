"use client";
import { Menu, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

import { cn } from "@/lib/cn";
import { useViewer } from "@/lib/session";

import { isActive, mobilePrimary, NAV } from "./nav";
import { Logo, NavList } from "./Sidebar";

/** Untere Leiste (Telefon) mit 4 Kernzielen + „Mehr“. */
export function MobileBottomBar({ onMore }: { onMore: () => void }) {
  const pathname = usePathname() ?? "/";
  const viewer = useViewer();
  const items = mobilePrimary(viewer)
    .map((h) => NAV.find((n) => n.href === h))
    .filter((n): n is (typeof NAV)[number] => !!n);
  return (
    <nav
      aria-label="Schnellnavigation"
      className="fixed inset-x-0 bottom-0 z-40 grid h-14 grid-cols-5 border-t border-line bg-bg/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
    >
      {items.map((n) => {
        const active = isActive(pathname, n.href);
        const Icon = n.icon;
        return (
          <Link
            key={n.href}
            href={n.href}
            aria-current={active ? "page" : undefined}
            className={cn("flex flex-col items-center justify-center gap-0.5 text-[10px]", active ? "text-fg" : "text-muted")}
          >
            <Icon className="size-5" aria-hidden />
            <span className="max-w-full truncate px-1">{n.short ?? n.label}</span>
          </Link>
        );
      })}
      <button type="button" onClick={onMore} className="flex flex-col items-center justify-center gap-0.5 text-[10px] text-muted">
        <Menu className="size-5" aria-hidden />
        Mehr
      </button>
    </nav>
  );
}

/** Ausklappbare Volle Navigation (Telefon). */
export function MobileDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const pathname = usePathname();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  useEffect(() => {
    onClose();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);
  return (
    <dialog
      ref={ref}
      aria-label="Navigation"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
      className="m-0 h-dvh max-h-dvh w-72 max-w-[85vw] border-r border-line bg-bg p-0 text-fg backdrop:bg-overlay motion-safe:animate-fade-in"
    >
      <div className="flex h-12 items-center justify-between border-b border-line px-3">
        <span className="flex items-center gap-2 text-sm font-semibold">
          <Logo /> Malin Paula Investieren
        </span>
        <button type="button" onClick={onClose} className="rounded p-1.5 text-muted hover:bg-surface-2" aria-label="Navigation schließen">
          <X className="size-4" aria-hidden />
        </button>
      </div>
      <nav className="overflow-y-auto px-2 py-3" aria-label="Bereiche">
        <NavList onNavigate={onClose} />
      </nav>
    </dialog>
  );
}
