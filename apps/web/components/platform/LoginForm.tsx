"use client";
/**
 * Anmeldung (Pflichtenheft Kap. 18): Benutzername oder E-Mail + Passwort → ggf. zweiter Faktor
 * (TOTP oder Wiederherstellungscode). Registrierung unter /registrieren; der Eigentümer entsteht per CLI.
 */
import { KeyRound, Lock, ShieldAlert } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";

import { Button, Field, Input } from "@/components/ui";
import { CODE_PATH, PRIVATE_SITE } from "@/lib/access";
import { api, ApiError } from "@/lib/api";
import { fmtDateTime, fmtTime } from "@/lib/format";
import type { SessionInfo } from "@/lib/types/core";
import type { LoginResponse } from "@/lib/types/platform";

type Step = "laden" | "passwort" | "totp" | "hinweis";

/** Nur interne Pfade als Weiterleitungsziel (kein offener Redirect). */
export function safeNext(raw: string | null): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//") || raw.startsWith("/\\") || raw.startsWith("/login") || raw.startsWith("/zugang"))
    return "/";
  return raw;
}

function lockMessage(e: ApiError): string {
  const until = (e.details as { locked_until?: string } | undefined)?.locked_until;
  if (!until) return "Zu viele Fehlversuche – das Konto ist vorübergehend gesperrt.";
  const d = new Date(until);
  const sameDay = d.toDateString() === new Date().toDateString();
  return `Zu viele Fehlversuche – das Konto ist gesperrt bis ${sameDay ? fmtTime(until) + " Uhr" : fmtDateTime(until)}. Die Sperrdauer wächst mit jeder weiteren Sperre.`;
}

function describe(e: unknown, step: "passwort" | "totp"): string {
  if (!(e instanceof ApiError)) return "Unbekannter Fehler – bitte erneut versuchen.";
  if (e.status === 0) return "Keine Verbindung zum Server.";
  if (e.status === 423) return lockMessage(e);
  if (e.status === 429) return "Zu viele Versuche in kurzer Zeit – bitte eine Minute warten.";
  if (step === "passwort" && e.status === 401) return "Benutzername/E-Mail oder Passwort ist falsch.";
  if (step === "totp" && e.code === "code_ungueltig") return "Code ungültig oder bereits verwendet. Uhrzeit des Geräts prüfen.";
  return e.message;
}

export function LoginForm() {
  const params = useSearchParams();
  const next = safeNext(params.get("next"));
  const [step, setStep] = useState<Step>("laden");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [useRecovery, setUseRecovery] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [remaining, setRemaining] = useState<number | null>(null);
  const codeRef = useRef<HTMLInputElement>(null);
  const userRef = useRef<HTMLInputElement>(null);

  const go = () => window.location.assign(next);

  // Bereits angemeldet bzw. Passwort schon bestätigt?
  useEffect(() => {
    let alive = true;
    api<SessionInfo>("/v1/auth/session")
      .then((s) => {
        if (!alive) return;
        if (s.authenticated) go();
        else setStep(s.mfa_required ? "totp" : "passwort");
      })
      .catch(() => alive && setStep("passwort"));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (step === "totp") codeRef.current?.focus();
    if (step === "passwort") userRef.current?.focus();
  }, [step, useRecovery]);

  const submitPassword = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const r = await api<LoginResponse>("/v1/auth/login", { method: "POST", body: { username: username.trim(), password } });
      setPassword("");
      if (r.authenticated) go();
      else if (r.mfa_required) setStep("totp");
    } catch (err) {
      setError(describe(err, "passwort"));
      setPassword("");
    } finally {
      setBusy(false);
    }
  };

  const submitCode = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const body = useRecovery ? { recovery_code: code.trim() } : { code: code.replace(/\s+/g, "") };
      const r = await api<LoginResponse>("/v1/auth/totp", { method: "POST", body });
      if (!r.authenticated) {
        setError("Anmeldung nicht abgeschlossen – bitte erneut versuchen.");
      } else if (useRecovery && typeof r.recovery_codes_remaining === "number") {
        setRemaining(r.recovery_codes_remaining);
        setStep("hinweis");
      } else {
        go();
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 401 && err.code === "nicht_angemeldet") {
        setStep("passwort");
        setError("Die Anmeldung ist abgelaufen – bitte Passwort erneut eingeben.");
      } else {
        setError(describe(err, "totp"));
      }
      setCode("");
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex items-center gap-2">
          <Lock className="size-5 text-accent" aria-hidden />
          <h1 className="text-lg font-semibold tracking-tight">
            {PRIVATE_SITE ? "Inhaber-Anmeldung" : "Anmelden bei malinpaulainvestieren"}
          </h1>
        </div>

        {step === "laden" ? (
          <p className="text-sm text-muted" role="status">
            Sitzung wird geprüft …
          </p>
        ) : null}

        {step === "passwort" ? (
          <form onSubmit={submitPassword} className="flex flex-col gap-4" noValidate>
            <p className="text-sm text-muted">Mit Benutzername oder E-Mail-Adresse und Passwort anmelden.</p>
            <Field label="Benutzername oder E-Mail" htmlFor="login-user">
              <Input
                ref={userRef}
                id="login-user"
                name="username"
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
              />
            </Field>
            <Field label="Passwort" htmlFor="login-pass">
              <Input
                id="login-pass"
                name="password"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </Field>
            {error ? <ErrorLine text={error} /> : null}
            <Button type="submit" variant="primary" loading={busy} disabled={!username.trim() || !password}>
              Anmelden
            </Button>
            <Link href="/passwort-vergessen" className="text-xs text-accent underline-offset-2 hover:underline">
              Passwort vergessen?
            </Link>
          </form>
        ) : null}

        {step === "totp" ? (
          <form onSubmit={submitCode} className="flex flex-col gap-4" noValidate>
            <div className="flex items-start gap-2 text-sm text-muted">
              <KeyRound className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden />
              <p>
                {useRecovery
                  ? "Einen der Wiederherstellungscodes eingeben. Jeder Code ist nur einmal gültig."
                  : "Sechsstelligen Code aus der Authenticator-App eingeben."}
              </p>
            </div>
            <Field label={useRecovery ? "Wiederherstellungscode" : "Bestätigungscode"} htmlFor="login-code">
              <Input
                ref={codeRef}
                id="login-code"
                name={useRecovery ? "recovery" : "otp"}
                autoComplete={useRecovery ? "off" : "one-time-code"}
                inputMode={useRecovery ? "text" : "numeric"}
                pattern={useRecovery ? undefined : "[0-9 ]*"}
                maxLength={useRecovery ? 20 : 7}
                placeholder={useRecovery ? "XXXX-XXXX-XXXX" : "123456"}
                className="font-mono tracking-widest"
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            </Field>
            {error ? <ErrorLine text={error} /> : null}
            <Button type="submit" variant="primary" loading={busy} disabled={code.trim().length < 6}>
              Bestätigen
            </Button>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <button
                type="button"
                className="text-accent underline-offset-2 hover:underline"
                onClick={() => {
                  setUseRecovery((v) => !v);
                  setCode("");
                  setError(null);
                }}
              >
                {useRecovery ? "Code aus der App verwenden" : "Wiederherstellungscode verwenden"}
              </button>
              <button
                type="button"
                className="text-muted underline-offset-2 hover:text-fg hover:underline"
                onClick={async () => {
                  try {
                    await api("/v1/auth/logout", { method: "POST" });
                  } catch {
                    /* egal */
                  }
                  setStep("passwort");
                  setCode("");
                  setError(null);
                }}
              >
                Abbrechen
              </button>
            </div>
          </form>
        ) : null}

        {step === "hinweis" ? (
          <div className="flex flex-col gap-4">
            <div className="flex items-start gap-2 rounded border border-warn/40 bg-warn-soft p-3 text-sm" role="status">
              <ShieldAlert className="mt-0.5 size-4 shrink-0 text-warn" aria-hidden />
              <p>
                Wiederherstellungscode verwendet. Noch <strong>{remaining ?? 0}</strong> Code(s) übrig.
                {(remaining ?? 0) <= 3 ? " Bitte unter Einstellungen › Sicherheit neue Codes erzeugen." : ""}
              </p>
            </div>
            <Button variant="primary" onClick={go}>
              Weiter
            </Button>
          </div>
        ) : null}

        {PRIVATE_SITE ? (
          <p className="mt-10 text-xs leading-relaxed text-muted">
            Nur für den Inhaber. Gäste kommen mit ihrem{" "}
            <Link href={CODE_PATH} className="text-accent underline-offset-2 hover:underline">
              Börsenpass
            </Link>{" "}
            hinein.
          </p>
        ) : (
          <p className="mt-10 text-xs leading-relaxed text-muted">
            Kein Konto?{" "}
            <Link href="/registrieren" className="text-accent underline-offset-2 hover:underline">
              Jetzt registrieren
            </Link>{" "}
            · Ohne Konto können Sie alle öffentlichen Seiten{" "}
            <Link href="/" className="text-accent underline-offset-2 hover:underline">
              lesen
            </Link>
            .
          </p>
        )}
        <nav aria-label="Rechtliches" className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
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

function ErrorLine({ text }: { text: string }) {
  return (
    <p role="alert" className="rounded border border-down/40 bg-down-soft px-3 py-2 text-sm text-fg">
      {text}
    </p>
  );
}
