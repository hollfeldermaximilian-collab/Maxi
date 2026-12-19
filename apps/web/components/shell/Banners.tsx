"use client";
import { FlaskConical, KeyRound, Unplug, WifiOff } from "lucide-react";
import Link from "next/link";

import { useOnline } from "@/lib/browser";
import { useSession } from "@/lib/session";
import { useStreamDegraded } from "@/lib/stream";

import { DataStatusBanner } from "./DataStatusBanner";

const bar = "flex items-start gap-2 border-b px-4 py-1.5 text-xs leading-5";
const icon = "mt-[3px] size-3.5 shrink-0";

export function GlobalBanners() {
  const session = useSession();
  const online = useOnline();
  const streamDown = useStreamDegraded();
  return (
    <div aria-live="polite">
      {session?.app?.demo_mode ? (
        <div className={`${bar} border-accent/40 bg-accent-soft text-fg`} role="status">
          <FlaskConical className={`${icon} text-accent`} aria-hidden />
          <p>
            <strong className="font-medium">Demo-Modus:</strong> Demo-Daten – synthetisch. Alle Kurse, Kennzahlen und Nachrichten sind künstlich
            erzeugt und nicht real.
          </p>
        </div>
      ) : null}
      {!online ? (
        <div className={`${bar} border-warn/40 bg-warn-soft text-fg`} role="alert">
          <WifiOff className={`${icon} text-warn`} aria-hidden />
          <p>Offline – angezeigte Daten können veraltet sein. Die Verbindung wird automatisch wiederhergestellt.</p>
        </div>
      ) : streamDown ? (
        <div className={`${bar} border-warn/40 bg-warn-soft text-fg`} role="status">
          <Unplug className={`${icon} text-warn`} aria-hidden />
          <p>Live-Verbindung getrennt – Kurse werden nicht automatisch aktualisiert. Neuer Verbindungsversuch läuft.</p>
        </div>
      ) : null}
      <DataStatusBanner />
      {session?.app?.require_2fa_setup ? (
        <div className={`${bar} border-warn/40 bg-warn-soft text-fg`} role="status">
          <KeyRound className={`${icon} text-warn`} aria-hidden />
          <p>
            Zwei-Faktor-Anmeldung ist noch nicht eingerichtet.{" "}
            <Link href="/einstellungen?tab=sicherheit" className="font-medium text-accent underline underline-offset-2">
              Jetzt einrichten
            </Link>
          </p>
        </div>
      ) : null}
    </div>
  );
}
