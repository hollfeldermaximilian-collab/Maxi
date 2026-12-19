"use client";
import { FlaskConical, KeyRound, MailWarning, Scale, Unplug, WifiOff } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { api, ApiError } from "@/lib/api";
import { useOnline } from "@/lib/browser";
import { isAdmin, needsVerification, useSession } from "@/lib/session";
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
      {needsVerification(session) ? <VerifyEmailBanner /> : null}
      {isAdmin(session) && session?.app?.legal_complete === false ? (
        <div className={`${bar} border-warn/40 bg-warn-soft text-fg`} role="status">
          <Scale className={`${icon} text-warn`} aria-hidden />
          <p>
            <strong className="font-medium">Impressum unvollständig:</strong> Pflichtangaben des Betreibers fehlen. Vor der Veröffentlichung
            IMPRESSUM_* setzen oder unter{" "}
            <Link href="/einstellungen?tab=persoenlich" className="font-medium text-accent underline underline-offset-2">
              Einstellungen › Rechtliches
            </Link>{" "}
            eintragen.
          </p>
        </div>
      ) : null}
    </div>
  );
}

function VerifyEmailBanner() {
  const [state, setState] = useState<"idle" | "busy" | "sent" | "error">("idle");
  const [msg, setMsg] = useState<string | null>(null);
  const resend = async () => {
    setState("busy");
    try {
      await api("/v1/auth/resend-verification", { method: "POST" });
      setState("sent");
      setMsg("Bestätigungslink wurde erneut gesendet.");
    } catch (e) {
      setState("error");
      setMsg(e instanceof ApiError && e.status === 429 ? "Bitte einige Minuten warten." : e instanceof Error ? e.message : "Fehler");
    }
  };
  return (
    <div className={`${bar} border-warn/40 bg-warn-soft text-fg`} role="status">
      <MailWarning className={`${icon} text-warn`} aria-hidden />
      <p>
        <strong className="font-medium">E-Mail-Adresse noch nicht bestätigt.</strong> Speichern (Watchlists, Portfolio, Alarme) ist erst nach
        der Bestätigung möglich. Bitte den Link in der E-Mail öffnen.{" "}
        {state === "sent" || state === "error" ? (
          <span>{msg}</span>
        ) : (
          <button type="button" onClick={() => void resend()} disabled={state === "busy"} className="font-medium text-accent underline underline-offset-2">
            {state === "busy" ? "Wird gesendet …" : "Link erneut senden"}
          </button>
        )}
      </p>
    </div>
  );
}
