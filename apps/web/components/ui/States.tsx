"use client";
import { AlertTriangle, Inbox, RotateCw, Settings2, WifiOff } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { ApiError, errorMessage } from "@/lib/api";
import { cn } from "@/lib/cn";

import { Button } from "./Button";

export function Loading({ rows = 3, className, label = "Lädt …" }: { rows?: number; className?: string; label?: string }) {
  return (
    <div role="status" aria-busy="true" className={cn("flex flex-col gap-2 py-2", className)}>
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="skeleton h-4" style={{ width: `${92 - ((i * 17) % 40)}%` }} />
      ))}
    </div>
  );
}

export function ErrorState({ error, retry, className }: { error: unknown; retry?: () => void; className?: string }) {
  const offline = error instanceof ApiError && error.status === 0;
  const Icon = offline ? WifiOff : AlertTriangle;
  return (
    <div role="alert" className={cn("flex flex-col items-start gap-2 py-4 text-sm", className)}>
      <div className="flex items-center gap-2 text-warn">
        <Icon className="size-4" aria-hidden />
        <span className="font-medium">{offline ? "Keine Verbindung" : "Laden fehlgeschlagen"}</span>
      </div>
      <p className="text-muted">{errorMessage(error)}</p>
      {retry ? (
        <Button size="sm" variant="secondary" onClick={retry}>
          <RotateCw aria-hidden /> Erneut versuchen
        </Button>
      ) : null}
    </div>
  );
}

export function Empty({ title, hint, action, className }: { title: ReactNode; hint?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-col items-start gap-1.5 py-6 text-sm", className)}>
      <div className="flex items-center gap-2 text-muted">
        <Inbox className="size-4" aria-hidden />
        <span className="font-medium text-fg">{title}</span>
      </div>
      {hint ? <p className="max-w-prose text-muted">{hint}</p> : null}
      {action ? <div className="mt-1">{action}</div> : null}
    </div>
  );
}

/** Funktion ohne Schlüssel/Lizenz: Konfigurationszustand mit Erklärung statt Attrappe. */
export function NotConfigured({
  reason,
  action = "Einstellungen › Datenquellen",
  href = "/einstellungen?tab=datenquellen",
  className,
}: {
  reason: ReactNode;
  action?: ReactNode;
  href?: string;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-start gap-1.5 border-l-2 border-line-strong py-2 pl-3 text-sm", className)}>
      <div className="flex items-center gap-2 font-medium text-fg">
        <Settings2 className="size-4 text-muted" aria-hidden /> Nicht konfiguriert
      </div>
      <p className="max-w-prose text-muted">{reason}</p>
      {href ? (
        <Link href={href} className="text-accent underline-offset-2 hover:underline">
          {action}
        </Link>
      ) : null}
    </div>
  );
}
