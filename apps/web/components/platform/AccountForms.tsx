"use client";
/**
 * Öffentliche Konto-Seiten: Registrieren, E-Mail bestätigen, Passwort vergessen/zurücksetzen.
 * Antworten verraten nie, ob eine E-Mail-Adresse bereits registriert ist (Backend: generische Meldungen).
 */
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";

import { Button, Field, Input } from "@/components/ui";
import { api, ApiError, useApi } from "@/lib/api";

import { AuthFrame, authErrorText, ErrorLine, fieldErrors, PASSWORD_RULES, SuccessLine } from "./AuthFrame";

type Registration = { open: boolean; reason: string | null; terms_version: string; privacy_version: string; password_min_length: number };
type OkMessage = { ok: boolean; message?: string };

const linkCls = "text-accent underline-offset-2 hover:underline";

function Checkbox({ id, checked, onChange, children }: { id: string; checked: boolean; onChange: (v: boolean) => void; children: React.ReactNode }) {
  return (
    <label htmlFor={id} className="flex items-start gap-2 text-sm text-fg">
      <input id={id} type="checkbox" className="mt-0.5 size-4 shrink-0 accent-[var(--mi-accent)]" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{children}</span>
    </label>
  );
}

export function RegisterForm() {
  const reg = useApi<Registration>("/v1/auth/registration");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [terms, setTerms] = useState(false);
  const [privacy, setPrivacy] = useState(false);
  const [website, setWebsite] = useState(""); // Honeypot – für Menschen unsichtbar
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [done, setDone] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setFields({});
    try {
      const r = await api<OkMessage>("/v1/auth/register", {
        method: "POST",
        body: { username: username.trim(), email: email.trim(), password, accept_terms: terms, accept_privacy: privacy, website },
      });
      setPassword("");
      setDone(r.message ?? "Bitte den Link in der E-Mail öffnen, um das Konto zu bestätigen.");
    } catch (err) {
      const f = fieldErrors(err);
      if (err instanceof ApiError && err.code === "benutzername_vergeben") f.username = err.message;
      setFields(f);
      setError(Object.keys(f).length ? null : authErrorText(err));
    } finally {
      setBusy(false);
    }
  };

  const footer = (
    <>
      Bereits registriert?{" "}
      <Link href="/login" className={linkCls}>
        Anmelden
      </Link>
    </>
  );

  if (done) {
    return (
      <AuthFrame title="Fast geschafft" footer={footer}>
        <SuccessLine>{done}</SuccessLine>
        <p className="mt-4 text-sm text-muted">
          Bis zur Bestätigung können Sie sich anmelden und alles lesen, aber noch nichts speichern. Keine E-Mail erhalten? Spam-Ordner prüfen oder
          nach der Anmeldung den Link erneut anfordern.
        </p>
      </AuthFrame>
    );
  }
  if (reg.data && !reg.data.open) {
    return (
      <AuthFrame title="Registrierung" footer={footer}>
        <SuccessLine>{reg.data.reason ?? "Die Registrierung ist derzeit geschlossen."}</SuccessLine>
      </AuthFrame>
    );
  }
  return (
    <AuthFrame title="Konto erstellen" footer={footer}>
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <p className="text-sm text-muted">Mit einem Konto speichern Sie eigene Watchlists, Portfolios und Alarme. Nur Sie sehen Ihre Daten.</p>
        <Field label="Benutzername" htmlFor="reg-user" hint="3–32 Zeichen: Buchstaben, Ziffern, Punkt, Binde- oder Unterstrich" error={fields.username}>
          <Input id="reg-user" name="username" autoComplete="username" autoCapitalize="none" spellCheck={false} required value={username} onChange={(e) => setUsername(e.target.value)} />
        </Field>
        <Field label="E-Mail-Adresse" htmlFor="reg-email" hint="Für den Bestätigungslink und das Zurücksetzen des Passworts" error={fields.email}>
          <Input id="reg-email" name="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field label="Passwort" htmlFor="reg-pass" hint={PASSWORD_RULES.join(" · ")} error={fields.password}>
          <Input id="reg-pass" name="password" type="password" autoComplete="new-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        {/* Spamschutz: verstecktes Feld, das nur Bots ausfüllen */}
        <div aria-hidden className="absolute -left-[9999px] h-px w-px overflow-hidden">
          <label htmlFor="reg-website">Website (nicht ausfüllen)</label>
          <input id="reg-website" name="website" tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} />
        </div>
        <Checkbox id="reg-terms" checked={terms} onChange={setTerms}>
          Ich stimme den{" "}
          <Link href="/rechtliches/nutzungsbedingungen" target="_blank" className={linkCls}>
            Nutzungsbedingungen
          </Link>{" "}
          zu und habe die{" "}
          <Link href="/rechtliches/risikohinweise" target="_blank" className={linkCls}>
            Risikohinweise
          </Link>{" "}
          gelesen.
        </Checkbox>
        <Checkbox id="reg-privacy" checked={privacy} onChange={setPrivacy}>
          Ich habe die{" "}
          <Link href="/rechtliches/datenschutz" target="_blank" className={linkCls}>
            Datenschutzhinweise
          </Link>{" "}
          zur Kenntnis genommen.
        </Checkbox>
        {error ? <ErrorLine text={error} /> : null}
        <Button type="submit" variant="primary" loading={busy} disabled={!username.trim() || !email.trim() || !password || !terms || !privacy}>
          Registrieren
        </Button>
      </form>
    </AuthFrame>
  );
}

export function VerifyEmail() {
  const token = useSearchParams().get("token") ?? "";
  const [state, setState] = useState<{ kind: "laden" | "ok" | "fehler"; text: string }>(() =>
    token
      ? { kind: "laden", text: "E-Mail-Adresse wird bestätigt …" }
      : { kind: "fehler", text: "Der Link ist unvollständig. Bitte den Link aus der E-Mail vollständig öffnen." },
  );
  const started = useRef(false);
  useEffect(() => {
    if (started.current || !token) return;
    started.current = true;
    api<OkMessage>("/v1/auth/verify-email", { method: "POST", body: { token } })
      .then((r) => setState({ kind: "ok", text: r.message ?? "E-Mail-Adresse bestätigt." }))
      .catch((e) => setState({ kind: "fehler", text: authErrorText(e) }));
  }, [token]);
  return (
    <AuthFrame title="E-Mail bestätigen">
      {state.kind === "laden" ? (
        <p role="status" className="text-sm text-muted">
          {state.text}
        </p>
      ) : state.kind === "ok" ? (
        <div className="flex flex-col gap-4">
          <SuccessLine>{state.text}</SuccessLine>
          <Link href="/" className={linkCls}>
            Zur Übersicht
          </Link>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <ErrorLine text={state.text} />
          <p className="text-sm text-muted">Nach der Anmeldung kann ein neuer Bestätigungslink angefordert werden (oben auf jeder Seite).</p>
          <Link href="/login" className={linkCls}>
            Zur Anmeldung
          </Link>
        </div>
      )}
    </AuthFrame>
  );
}

export function ForgotPasswordForm() {
  const [login, setLogin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await api<OkMessage>("/v1/auth/password/forgot", { method: "POST", body: { login: login.trim() } });
      setDone(r.message ?? "Falls ein Konto existiert, wurde eine E-Mail mit einem Link gesendet.");
    } catch (err) {
      setError(authErrorText(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <AuthFrame
      title="Passwort vergessen"
      footer={
        <Link href="/login" className={linkCls}>
          Zurück zur Anmeldung
        </Link>
      }
    >
      {done ? (
        <SuccessLine>{done}</SuccessLine>
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
          <p className="text-sm text-muted">Benutzername oder E-Mail-Adresse eingeben. Der Link zum Zurücksetzen ist 1 Stunde gültig.</p>
          <Field label="Benutzername oder E-Mail" htmlFor="fg-login">
            <Input id="fg-login" name="login" autoComplete="username" autoCapitalize="none" spellCheck={false} value={login} onChange={(e) => setLogin(e.target.value)} />
          </Field>
          {error ? <ErrorLine text={error} /> : null}
          <Button type="submit" variant="primary" loading={busy} disabled={!login.trim()}>
            Link anfordern
          </Button>
        </form>
      )}
    </AuthFrame>
  );
}

export function ResetPasswordForm() {
  const token = useSearchParams().get("token") ?? "";
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<string | undefined>(undefined);
  const [done, setDone] = useState<string | null>(null);
  const mismatch = repeat.length > 0 && repeat !== password;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setFieldError(undefined);
    try {
      const r = await api<OkMessage>("/v1/auth/password/reset", { method: "POST", body: { token, new_password: password } });
      setPassword("");
      setRepeat("");
      setDone(r.message ?? "Passwort geändert – bitte neu anmelden.");
    } catch (err) {
      const f = fieldErrors(err);
      if (f.password) setFieldError(f.password);
      else setError(authErrorText(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <AuthFrame title="Neues Passwort festlegen">
      {done ? (
        <div className="flex flex-col gap-4">
          <SuccessLine>{done}</SuccessLine>
          <Link href="/login" className={linkCls}>
            Zur Anmeldung
          </Link>
        </div>
      ) : !token ? (
        <div className="flex flex-col gap-4">
          <ErrorLine text="Der Link ist unvollständig. Bitte den Link aus der E-Mail vollständig öffnen." />
          <Link href="/passwort-vergessen" className={linkCls}>
            Neuen Link anfordern
          </Link>
        </div>
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
          <Field label="Neues Passwort" htmlFor="rs-pass" hint={PASSWORD_RULES.join(" · ")} error={fieldError}>
            <Input id="rs-pass" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          <Field label="Passwort wiederholen" htmlFor="rs-repeat" error={mismatch ? "Die Passwörter stimmen nicht überein" : undefined}>
            <Input id="rs-repeat" type="password" autoComplete="new-password" value={repeat} onChange={(e) => setRepeat(e.target.value)} />
          </Field>
          {error ? <ErrorLine text={error} /> : null}
          <p className="text-xs text-muted">Nach dem Ändern werden alle angemeldeten Geräte abgemeldet.</p>
          <Button type="submit" variant="primary" loading={busy} disabled={!password || password !== repeat}>
            Passwort speichern
          </Button>
          <Link href="/passwort-vergessen" className={`${linkCls} text-xs`}>
            Link abgelaufen? Neuen Link anfordern
          </Link>
        </form>
      )}
    </AuthFrame>
  );
}
