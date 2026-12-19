"use client";
/** Gemeinsamer Rahmen der Konto-Seiten (Anmeldung, Registrierung, Bestätigung, Passwort). */
import Link from "next/link";
import type { ReactNode } from "react";

import { Logo } from "@/components/shell/Sidebar";
import { ApiError } from "@/lib/api";

export function AuthFrame({ title, children, footer }: { title: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm">
        <Link href="/" className="mb-8 flex items-center gap-2 text-sm font-semibold tracking-tight" aria-label="Malin Paula Investieren – zur Startseite">
          <Logo className="size-6" />
          Malin Paula Investieren
        </Link>
        <h1 className="mb-4 text-lg font-semibold tracking-tight">{title}</h1>
        {children}
        {footer ? <div className="mt-8 text-xs leading-relaxed text-muted">{footer}</div> : null}
        <nav aria-label="Rechtliches" className="mt-8 flex flex-wrap gap-x-4 gap-y-1 border-t border-line pt-4 text-xs text-muted">
          <Link href="/rechtliches/impressum" className="hover:text-fg">
            Impressum
          </Link>
          <Link href="/rechtliches/datenschutz" className="hover:text-fg">
            Datenschutz
          </Link>
          <Link href="/rechtliches/nutzungsbedingungen" className="hover:text-fg">
            Nutzungsbedingungen
          </Link>
          <Link href="/rechtliches/risikohinweise" className="hover:text-fg">
            Risikohinweise
          </Link>
        </nav>
      </div>
    </main>
  );
}

export function ErrorLine({ text }: { text: string }) {
  return (
    <p role="alert" className="rounded border border-down/40 bg-down-soft px-3 py-2 text-sm text-fg">
      {text}
    </p>
  );
}

export function SuccessLine({ children }: { children: ReactNode }) {
  return (
    <div role="status" className="rounded border border-line-strong bg-surface px-3 py-2 text-sm text-fg">
      {children}
    </div>
  );
}

/** Feldbezogene Meldungen aus `details` (422 validierung / passwort_schwach). */
export function fieldErrors(e: unknown): Record<string, string> {
  if (!(e instanceof ApiError)) return {};
  const d = e.details;
  if (Array.isArray(d)) return { password: d.map(String).join(" · ") };
  if (d && typeof d === "object") {
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(d as Record<string, unknown>)) out[k] = Array.isArray(v) ? v.map(String).join(" · ") : String(v);
    return out;
  }
  return {};
}

export function authErrorText(e: unknown): string {
  if (!(e instanceof ApiError)) return "Unbekannter Fehler – bitte erneut versuchen.";
  if (e.status === 0) return "Keine Verbindung zum Server.";
  if (e.status === 429) return "Zu viele Versuche in kurzer Zeit – bitte später erneut versuchen.";
  return e.message;
}

export const PASSWORD_RULES = [
  "Mindestens 12 Zeichen",
  "Mindestens drei Zeichenarten (klein, groß, Ziffer, Sonderzeichen)",
  "Darf den Benutzernamen nicht enthalten",
];
