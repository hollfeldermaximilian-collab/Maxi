"use client";
/**
 * Gesperrte Inhalte (docs/KONTEN.md):
 * - `LicenseLocked`: Werte aus einer Quelle ohne Anzeigerecht für diese Rolle („nicht_lizenziert“).
 *   Es werden nie Ersatzwerte gezeigt.
 * - `SignInToSave`: Besucher sehen statt Speichern-Knöpfen einen Hinweis zur Anmeldung/Registrierung;
 *   angemeldete Nutzer ohne bestätigte E-Mail einen Bestätigungshinweis.
 */
import { Lock, LogIn } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

import { cn } from "@/lib/cn";
import { needsVerification, useSession, useViewer } from "@/lib/session";

export const LICENSE_STATUS = "nicht_lizenziert";
export const LICENSE_LABEL = "Nur mit lizenzierter Datenquelle verfügbar";

/** true, wenn ein API-Objekt den Lizenzstatus trägt (status oder freshness.status). */
export function isLicenseLocked(v: unknown): boolean {
  if (!v || typeof v !== "object") return false;
  const o = v as { status?: unknown; freshness?: { status?: unknown } | null };
  return o.status === LICENSE_STATUS || o.freshness?.status === LICENSE_STATUS;
}

export function LicenseLocked({ reason, className, compact = false }: { reason?: ReactNode; className?: string; compact?: boolean }) {
  if (compact) {
    return (
      <span className={cn("inline-flex items-center gap-1 text-xs text-faint", className)} title={LICENSE_LABEL}>
        <Lock className="size-3" aria-hidden />
        <span>{LICENSE_LABEL}</span>
      </span>
    );
  }
  return (
    <div className={cn("flex flex-col items-start gap-1.5 border-l-2 border-line-strong py-2 pl-3 text-sm", className)} role="note">
      <div className="flex items-center gap-2 font-medium text-fg">
        <Lock className="size-4 text-muted" aria-hidden /> {LICENSE_LABEL}
      </div>
      <p className="max-w-prose text-muted">
        {reason ??
          "Die Nutzungsbedingungen dieser Datenquelle erlauben keine öffentliche Anzeige. Sobald ein lizenzierter Anbieter angebunden ist, erscheinen die Werte hier."}
      </p>
      <Link href="/rechtliches/quellen" className="text-accent underline-offset-2 hover:underline">
        Quellenangaben
      </Link>
    </div>
  );
}

/** Kann der Betrachter persönliche Daten speichern? */
export function useCanSave(): { canSave: boolean; reason: "besucher" | "unbestaetigt" | null } {
  const viewer = useViewer();
  const session = useSession();
  if (viewer === "besucher") return { canSave: false, reason: "besucher" };
  if (needsVerification(session)) return { canSave: false, reason: "unbestaetigt" };
  return { canSave: true, reason: null };
}

export function SignInToSave({ className, compact = false }: { className?: string; compact?: boolean }) {
  const pathname = usePathname() ?? "/";
  const { reason } = useCanSave();
  if (!reason) return null;
  if (reason === "unbestaetigt") {
    return (
      <p className={cn("text-xs text-muted", className)} role="note">
        Zum Speichern bitte zuerst die E-Mail-Adresse bestätigen.
      </p>
    );
  }
  const next = pathname === "/" ? "" : `?next=${encodeURIComponent(pathname)}`;
  return (
    <p className={cn("inline-flex flex-wrap items-center gap-1 text-xs text-muted", className)} role="note">
      <LogIn className="size-3.5 shrink-0" aria-hidden />
      {compact ? null : <span>Zum Speichern</span>}
      <Link href={`/login${next}`} className="font-medium text-accent underline-offset-2 hover:underline">
        {compact ? "Zum Speichern anmelden" : "anmelden"}
      </Link>
      <span>oder</span>
      <Link href="/registrieren" className="font-medium text-accent underline-offset-2 hover:underline">
        registrieren
      </Link>
    </p>
  );
}
