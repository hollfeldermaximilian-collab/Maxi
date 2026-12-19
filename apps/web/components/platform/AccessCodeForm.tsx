"use client";
/**
 * Börsenpass-Bildschirm der privaten Seite: das einzige, was ohne Zugang sichtbar ist.
 * Ein Feld, ein Knopf – kein Benutzername, kein Passwort. Der Code funktioniert genau einmal;
 * danach merkt sich dieses Gerät den Zugang (HttpOnly-Cookie, serverseitig geprüft).
 */
import { ArrowRight, Ticket } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";

import { Logo } from "@/components/shell/Sidebar";
import { Button } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import type { SessionInfo } from "@/lib/types/core";

import { safeNext } from "./LoginForm";

const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const BODY_LEN = 12;

/**
 * Eingabe hübsch halten: nur der 12-stellige Teil hinter dem festen „MPI-“, in Vierergruppen.
 * Großbuchstaben, verwechselbare Zeichen (O→0, I/L→1) ersetzt. Ein eingefügter ganzer Code
 * („MPI-7K3Q-…“) wird erkannt: Ein „I“ kommt in Codes nie vor, „MPI“ am Anfang ist also immer das Präfix.
 */
export function formatPass(raw: string): string {
  let s = raw.toUpperCase().replace(/[^0-9A-Z]/g, "");
  if (s.startsWith("MPI")) s = s.slice(3);
  s = s
    .replace(/O/g, "0")
    .replace(/[IL]/g, "1")
    .split("")
    .filter((c) => ALPHABET.includes(c))
    .join("")
    .slice(0, BODY_LEN);
  return (s.match(/.{1,4}/g) ?? []).join("-");
}

export function passComplete(body: string): boolean {
  return body.replace(/-/g, "").length === BODY_LEN;
}

function describe(e: unknown): string {
  if (!(e instanceof ApiError)) return "Unbekannter Fehler – bitte erneut versuchen.";
  if (e.status === 0) return "Keine Verbindung zum Server.";
  if (e.status === 429) return "Zu viele Versuche – bitte eine Minute warten.";
  if (e.status === 401) return "Dieser Börsenpass ist ungültig oder wurde schon benutzt.";
  return e.message;
}

export function AccessCodeForm() {
  const params = useSearchParams();
  const next = safeNext(params.get("next"));
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(true);
  const inputRef = useRef<HTMLInputElement>(null);

  // Gerät schon freigeschaltet? Dann direkt weiter.
  useEffect(() => {
    let alive = true;
    api<SessionInfo>("/v1/auth/session")
      .then((s) => {
        if (!alive) return;
        if (s.authenticated) window.location.assign(next);
        else setChecking(false);
      })
      .catch(() => alive && setChecking(false));
    return () => {
      alive = false;
    };
  }, [next]);

  useEffect(() => {
    if (!checking) inputRef.current?.focus();
  }, [checking]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!passComplete(code)) {
      setError("Der Börsenpass hat 12 Zeichen, z. B. MPI-7K3Q-9XWD-2HFA.");
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const r = await api<SessionInfo>("/v1/auth/code", {
        method: "POST",
        body: { code: `MPI-${code}` },
      });
      if (r.authenticated) {
        window.location.assign(next);
        return;
      }
      setError("Freischalten nicht abgeschlossen – bitte erneut versuchen.");
    } catch (err) {
      setError(describe(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-10 flex items-center gap-2 text-sm font-semibold tracking-tight">
          <Logo className="size-6" />
          malinpaulainvestieren
        </div>

        <div className="mb-6 flex items-start gap-3">
          <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-md border border-line-strong bg-surface">
            <Ticket className="size-4 text-accent" aria-hidden />
          </span>
          <div>
            <h1 className="text-lg font-semibold tracking-tight">Börsenpass</h1>
            <p className="text-sm text-muted">Private Seite – Zutritt nur mit deinem persönlichen Börsenpass.</p>
          </div>
        </div>

        {checking ? (
          <p className="text-sm text-muted" role="status">
            Gerät wird geprüft …
          </p>
        ) : (
          <form onSubmit={submit} className="flex flex-col gap-3" noValidate>
            <label htmlFor="boersenpass" className="text-xs font-medium text-muted">
              Börsenpass eingeben
            </label>
            <div className="flex h-12 w-full items-center rounded-md border border-line-strong bg-bg transition-colors focus-within:border-accent">
              <span className="select-none pl-3 font-mono text-lg tracking-[0.12em] text-faint" aria-hidden>
                MPI-
              </span>
              <input
                ref={inputRef}
                id="boersenpass"
                name="boersenpass"
                value={code}
                onChange={(e) => {
                  setCode(formatPass(e.target.value));
                  setError(null);
                }}
                placeholder="XXXX-XXXX-XXXX"
                autoComplete="one-time-code"
                autoCapitalize="characters"
                autoCorrect="off"
                spellCheck={false}
                inputMode="text"
                maxLength={24}
                aria-invalid={!!error || undefined}
                aria-describedby={error ? "boersenpass-fehler" : "boersenpass-hinweis"}
                aria-label="Börsenpass (12 Zeichen hinter MPI-)"
                className="num h-full min-w-0 flex-1 bg-transparent pr-3 font-mono text-lg tracking-[0.12em] text-fg outline-none placeholder:text-faint"
              />
            </div>
            {error ? (
              <p id="boersenpass-fehler" role="alert" className="rounded border border-down/40 bg-down-soft px-3 py-2 text-sm text-fg">
                {error}
              </p>
            ) : null}
            <Button type="submit" variant="primary" loading={busy} disabled={!passComplete(code)} className="h-11">
              Freischalten <ArrowRight aria-hidden />
            </Button>
            <p id="boersenpass-hinweis" className="text-xs leading-relaxed text-muted">
              Jeder Börsenpass funktioniert genau einmal. Danach merkt sich dieses Gerät den Zugang – du musst nichts mehr eingeben. Einen
              Börsenpass bekommst du nur persönlich vom Inhaber.
            </p>
          </form>
        )}

        <p className="mt-8 text-xs leading-relaxed text-faint">
          Nur Information und Prognosen, keine Anlageberatung und kein Versprechen. Mit dem Freischalten gelten die{" "}
          <Link href="/rechtliches/nutzungsbedingungen" className="underline underline-offset-2 hover:text-fg">
            Nutzungsbedingungen
          </Link>{" "}
          und{" "}
          <Link href="/rechtliches/risikohinweise" className="underline underline-offset-2 hover:text-fg">
            Risikohinweise
          </Link>
          .
        </p>
        <nav aria-label="Rechtliches" className="mt-6 flex flex-wrap gap-x-4 gap-y-1 border-t border-line pt-4 text-xs text-muted">
          <Link href="/rechtliches/impressum" className="hover:text-fg">
            Impressum
          </Link>
          <Link href="/rechtliches/datenschutz" className="hover:text-fg">
            Datenschutz
          </Link>
        </nav>
      </div>
    </main>
  );
}
