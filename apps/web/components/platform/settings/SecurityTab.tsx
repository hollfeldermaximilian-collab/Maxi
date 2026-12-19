"use client";
/** Sicherheit: Passwort, Zwei-Faktor-Anmeldung (TOTP), Wiederherstellungscodes, Sitzungen. */
import { useQueryClient } from "@tanstack/react-query";
import { Copy, Download, KeyRound, LogOut, ShieldCheck, ShieldOff } from "lucide-react";
import { useState, type FormEvent } from "react";

import { Badge, Button, DataTable, Dialog, ErrorState, Field, Input, Loading, Panel, type Column } from "@/components/ui";
import { api, ApiError, useApi } from "@/lib/api";
import { fmtDateTime, fmtRelative } from "@/lib/format";
import type { PasswordPolicy, SessionRow, TotpSetup, TotpStatus } from "@/lib/types/platform";

import { saveText, validationText } from "../hooks";

function Message({ tone, children }: { tone: "ok" | "error"; children: React.ReactNode }) {
  return (
    <p
      role={tone === "error" ? "alert" : "status"}
      className={
        tone === "error"
          ? "rounded border border-down/40 bg-down-soft px-3 py-2 text-sm"
          : "rounded border border-up/40 bg-up-soft px-3 py-2 text-sm"
      }
    >
      {children}
    </p>
  );
}

function useInvalidateSession() {
  const qc = useQueryClient();
  return () =>
    qc.invalidateQueries({
      predicate: (q) => typeof q.queryKey[0] === "string" && (q.queryKey[0] as string).startsWith("/v1/auth/"),
    });
}

// --------------------------------------------------------------------------- Passwort
function PasswordPanel() {
  const policy = useApi<PasswordPolicy>("/v1/auth/password/policy");
  const [cur, setCur] = useState("");
  const [next, setNext] = useState("");
  const [repeat, setRepeat] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const invalidate = useInvalidateSession();

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setMsg(null);
    if (next !== repeat) {
      setMsg({ tone: "error", text: "Die neuen Passwörter stimmen nicht überein." });
      return;
    }
    setBusy(true);
    try {
      const r = await api<{ ok: boolean; sessions_revoked: number }>("/v1/auth/password", {
        method: "POST",
        body: { current_password: cur, new_password: next },
      });
      setMsg({
        tone: "ok",
        text: `Passwort geändert. ${r.sessions_revoked ? `${r.sessions_revoked} andere Sitzung(en) wurden abgemeldet.` : ""}`,
      });
      setCur("");
      setNext("");
      setRepeat("");
      void invalidate();
    } catch (err) {
      setMsg({ tone: "error", text: validationText(err) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel title="Passwort ändern">
      <form onSubmit={submit} className="grid max-w-xl gap-3 pb-4">
        <Field label="Aktuelles Passwort" htmlFor="pw-cur">
          <Input id="pw-cur" type="password" autoComplete="current-password" value={cur} onChange={(e) => setCur(e.target.value)} />
        </Field>
        <Field
          label="Neues Passwort"
          htmlFor="pw-new"
          hint={policy.data ? policy.data.rules.join(" · ") : undefined}
        >
          <Input id="pw-new" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />
        </Field>
        <Field label="Neues Passwort wiederholen" htmlFor="pw-rep">
          <Input id="pw-rep" type="password" autoComplete="new-password" value={repeat} onChange={(e) => setRepeat(e.target.value)} />
        </Field>
        {msg ? <Message tone={msg.tone}>{msg.text}</Message> : null}
        <div>
          <Button type="submit" variant="primary" loading={busy} disabled={!cur || !next || !repeat}>
            Passwort ändern
          </Button>
        </div>
        <p className="text-xs text-faint">Nach der Änderung werden alle anderen Sitzungen abgemeldet.</p>
      </form>
    </Panel>
  );
}

// --------------------------------------------------------------------------- Wiederherstellungscodes
function RecoveryCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const [confirmed, setConfirmed] = useState(false);
  const [copied, setCopied] = useState(false);
  const text = codes.join("\n");
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm">
        Diese <strong>{codes.length} Wiederherstellungscodes</strong> werden <strong>nur jetzt</strong> angezeigt. Jeder
        Code funktioniert genau einmal, falls die Authenticator-App nicht verfügbar ist. Sicher speichern (z. B.
        Passwortmanager oder ausgedruckt).
      </p>
      <ul className="grid grid-cols-2 gap-x-6 gap-y-1 rounded border border-line bg-surface p-3 font-mono text-sm" aria-label="Wiederherstellungscodes">
        {codes.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="secondary"
          size="sm"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(text);
              setCopied(true);
            } catch {
              setCopied(false);
            }
          }}
        >
          <Copy aria-hidden className="size-4" /> {copied ? "Kopiert" : "Kopieren"}
        </Button>
        <Button variant="secondary" size="sm" onClick={() => saveText("malinpaulainvestieren-wiederherstellungscodes.txt", text + "\n")}>
          <Download aria-hidden className="size-4" /> Als Textdatei speichern
        </Button>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
        Ich habe die Codes sicher gespeichert.
      </label>
      <div>
        <Button variant="primary" disabled={!confirmed} onClick={onDone}>
          Fertig
        </Button>
      </div>
    </div>
  );
}

// --------------------------------------------------------------------------- Zwei-Faktor
function TotpPanel() {
  const status = useApi<TotpStatus>("/v1/auth/totp/status");
  const invalidate = useInvalidateSession();
  const [setup, setSetup] = useState<TotpSetup | null>(null);
  const [code, setCode] = useState("");
  const [codes, setCodes] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [dialog, setDialog] = useState<null | "disable" | "regenerate">(null);
  const [dlgPassword, setDlgPassword] = useState("");
  const [dlgCode, setDlgCode] = useState("");
  const [dlgError, setDlgError] = useState<string | null>(null);

  const start = async () => {
    setMsg(null);
    setBusy(true);
    try {
      setSetup(await api<TotpSetup>("/v1/auth/totp/setup", { method: "POST" }));
      setCode("");
    } catch (e) {
      setMsg({ tone: "error", text: validationText(e) });
    } finally {
      setBusy(false);
    }
  };

  const enable = async (e: FormEvent) => {
    e.preventDefault();
    setMsg(null);
    setBusy(true);
    try {
      const r = await api<{ recovery_codes: string[] }>("/v1/auth/totp/enable", { method: "POST", body: { code: code.replace(/\s+/g, "") } });
      setSetup(null);
      setCodes(r.recovery_codes);
      void status.refetch();
      void invalidate();
    } catch (err) {
      if (err instanceof ApiError && (err.code === "einrichtung_abgelaufen" || err.code === "keine_einrichtung")) setSetup(null);
      setMsg({ tone: "error", text: validationText(err) });
    } finally {
      setBusy(false);
    }
  };

  const closeDialog = () => {
    setDialog(null);
    setDlgPassword("");
    setDlgCode("");
    setDlgError(null);
  };

  const confirmDialog = async (e: FormEvent) => {
    e.preventDefault();
    setDlgError(null);
    setBusy(true);
    try {
      if (dialog === "disable") {
        await api("/v1/auth/totp/disable", { method: "POST", body: { password: dlgPassword, code: dlgCode.trim() } });
        setMsg({ tone: "ok", text: "Zwei-Faktor-Anmeldung deaktiviert." });
      } else {
        const r = await api<{ recovery_codes: string[] }>("/v1/auth/recovery-codes", {
          method: "POST",
          body: { password: dlgPassword, code: dlgCode.trim() },
        });
        setCodes(r.recovery_codes);
      }
      closeDialog();
      void status.refetch();
      void invalidate();
    } catch (err) {
      setDlgError(validationText(err));
    } finally {
      setBusy(false);
    }
  };

  if (status.isPending) return <Panel title="Zwei-Faktor-Anmeldung"><Loading rows={2} /></Panel>;
  if (status.isError) return <Panel title="Zwei-Faktor-Anmeldung"><ErrorState error={status.error} retry={() => void status.refetch()} /></Panel>;
  const st = status.data;

  return (
    <Panel
      title="Zwei-Faktor-Anmeldung (TOTP)"
      actions={
        st.enabled ? (
          <Badge tone="positive" icon={<ShieldCheck className="size-3.5" aria-hidden />}>
            aktiv
          </Badge>
        ) : (
          <Badge tone={st.required ? "warning" : "neutral"} icon={<ShieldOff className="size-3.5" aria-hidden />}>
            {st.required ? "erforderlich – nicht eingerichtet" : "nicht aktiv"}
          </Badge>
        )
      }
    >
      <div className="flex max-w-2xl flex-col gap-3 pb-4">
        {msg ? <Message tone={msg.tone}>{msg.text}</Message> : null}

        {codes ? (
          <RecoveryCodes codes={codes} onDone={() => setCodes(null)} />
        ) : st.enabled ? (
          <>
            <p className="text-sm text-muted">
              Bei jeder Anmeldung wird zusätzlich ein Code aus der Authenticator-App abgefragt. Verbleibende
              Wiederherstellungscodes: <strong className="text-fg">{st.recovery_codes_remaining}</strong>
              {st.recovery_generated_at ? ` (erzeugt ${fmtDateTime(st.recovery_generated_at)})` : ""}.
            </p>
            {st.recovery_codes_remaining <= 3 ? (
              <Message tone="error">Nur noch wenige Wiederherstellungscodes übrig – bitte neue erzeugen.</Message>
            ) : null}
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" onClick={() => setDialog("regenerate")}>
                <KeyRound aria-hidden className="size-4" /> Neue Wiederherstellungscodes
              </Button>
              <Button variant="danger" onClick={() => setDialog("disable")}>
                Deaktivieren
              </Button>
            </div>
            {st.required ? (
              <p className="text-xs text-faint">
                Die Zwei-Faktor-Anmeldung ist für diese Installation vorgeschrieben (REQUIRE_2FA). Nach dem Deaktivieren
                sind bis zur erneuten Einrichtung nur Anmeldung, Profil und Sicherheitseinstellungen nutzbar.
              </p>
            ) : null}
          </>
        ) : setup ? (
          <form onSubmit={enable} className="flex flex-col gap-3">
            <ol className="list-decimal space-y-1 pl-5 text-sm text-muted">
              <li>QR-Code mit einer Authenticator-App scannen (z. B. eine TOTP-fähige App oder ein Passwortmanager).</li>
              <li>Den angezeigten sechsstelligen Code eingeben.</li>
            </ol>
            <div className="flex flex-wrap items-start gap-4">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={setup.qr_data_uri} alt="QR-Code für die Authenticator-App" width={192} height={192} className="rounded bg-white p-2" />
              <div className="min-w-0 flex-1 text-sm">
                <p className="text-muted">Manuelle Eingabe des Schlüssels:</p>
                <code className="mt-1 block break-all rounded border border-line bg-surface px-2 py-1 font-mono text-xs">{setup.secret}</code>
                <p className="mt-2 text-xs text-faint">
                  Aussteller „{setup.issuer}“, 6 Ziffern, 30 Sekunden. Die Einrichtung muss innerhalb von 30 Minuten
                  abgeschlossen werden.
                </p>
              </div>
            </div>
            <Field label="Code aus der App" htmlFor="totp-code">
              <Input
                id="totp-code"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={7}
                className="max-w-40 font-mono tracking-widest"
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            </Field>
            <div className="flex gap-2">
              <Button type="submit" variant="primary" loading={busy} disabled={code.replace(/\s+/g, "").length !== 6}>
                Aktivieren
              </Button>
              <Button type="button" variant="ghost" onClick={() => setSetup(null)}>
                Abbrechen
              </Button>
            </div>
          </form>
        ) : (
          <>
            <p className="text-sm text-muted">
              Schützt den Zugang zusätzlich mit einem zeitbasierten Einmalcode (TOTP). Bei der Aktivierung werden zehn
              Wiederherstellungscodes erzeugt und einmalig angezeigt.
            </p>
            <div>
              <Button variant="primary" loading={busy} onClick={start}>
                <ShieldCheck aria-hidden className="size-4" /> Einrichten
              </Button>
            </div>
          </>
        )}
        <p className="text-xs text-faint">
          Passkeys (WebAuthn) werden derzeit nicht unterstützt.
        </p>
      </div>

      <Dialog
        open={dialog !== null}
        onClose={closeDialog}
        title={dialog === "disable" ? "Zwei-Faktor-Anmeldung deaktivieren" : "Neue Wiederherstellungscodes erzeugen"}
        size="sm"
      >
        <form onSubmit={confirmDialog} className="flex flex-col gap-3">
          <p className="text-sm text-muted">
            {dialog === "disable"
              ? "Zur Bestätigung Passwort und aktuellen Code eingeben."
              : "Die bisherigen Wiederherstellungscodes werden ungültig. Zur Bestätigung Passwort und aktuellen Code eingeben."}
          </p>
          <Field label="Passwort" htmlFor="dlg-pw">
            <Input id="dlg-pw" type="password" autoComplete="current-password" value={dlgPassword} onChange={(e) => setDlgPassword(e.target.value)} />
          </Field>
          <Field label="Code aus der App" htmlFor="dlg-code">
            <Input
              id="dlg-code"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={7}
              className="font-mono tracking-widest"
              value={dlgCode}
              onChange={(e) => setDlgCode(e.target.value)}
            />
          </Field>
          {dlgError ? <Message tone="error">{dlgError}</Message> : null}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={closeDialog}>
              Abbrechen
            </Button>
            <Button type="submit" variant={dialog === "disable" ? "danger" : "primary"} loading={busy} disabled={!dlgPassword || dlgCode.trim().length < 6}>
              {dialog === "disable" ? "Deaktivieren" : "Codes erzeugen"}
            </Button>
          </div>
        </form>
      </Dialog>
    </Panel>
  );
}

// --------------------------------------------------------------------------- Sitzungen
function shortAgent(ua: string | null): string {
  if (!ua) return "Unbekanntes Gerät";
  const browser = /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : null;
  const os = /iPhone|iPad/.test(ua) ? "iOS" : /Android/.test(ua) ? "Android" : /Mac OS X/.test(ua) ? "macOS" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : null;
  if (browser || os) return [browser, os].filter(Boolean).join(" · ");
  return ua.slice(0, 60);
}

function SessionsPanel() {
  const q = useApi<{ items: SessionRow[] }>("/v1/auth/sessions");
  const [busy, setBusy] = useState<number | "alle" | null>(null);
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  const revoke = async (id: number) => {
    setBusy(id);
    setMsg(null);
    try {
      await api(`/v1/auth/sessions/${id}`, { method: "DELETE" });
      await q.refetch();
    } catch (e) {
      setMsg({ tone: "error", text: validationText(e) });
    } finally {
      setBusy(null);
    }
  };
  const revokeOthers = async () => {
    setBusy("alle");
    setMsg(null);
    try {
      const r = await api<{ revoked: number }>("/v1/auth/sessions/revoke-others", { method: "POST" });
      setMsg({ tone: "ok", text: `${r.revoked} Sitzung(en) abgemeldet.` });
      await q.refetch();
    } catch (e) {
      setMsg({ tone: "error", text: validationText(e) });
    } finally {
      setBusy(null);
    }
  };

  const columns: Column<SessionRow>[] = [
    {
      key: "geraet",
      header: "Gerät",
      cell: (r) => (
        <span className="flex items-center gap-2">
          <span title={r.user_agent ?? undefined}>{shortAgent(r.user_agent)}</span>
          {r.current ? <Badge tone="info">diese Sitzung</Badge> : null}
        </span>
      ),
    },
    { key: "ip", header: "IP-Adresse", cell: (r) => <span className="font-mono text-xs">{r.ip ?? "–"}</span>, hideBelow: "sm" },
    { key: "seit", header: "Angemeldet", cell: (r) => fmtDateTime(r.created_at), sortValue: (r) => r.created_at ?? "", hideBelow: "md" },
    { key: "aktiv", header: "Zuletzt aktiv", cell: (r) => fmtRelative(r.last_seen_at), sortValue: (r) => r.last_seen_at ?? "" },
    {
      key: "aktion",
      header: "",
      srHeader: "Aktion",
      align: "right",
      cell: (r) =>
        r.current ? null : (
          <Button size="sm" variant="ghost" loading={busy === r.id} onClick={() => void revoke(r.id)}>
            Abmelden
          </Button>
        ),
    },
  ];

  return (
    <Panel
      title="Aktive Sitzungen"
      actions={
        <Button size="sm" variant="secondary" loading={busy === "alle"} onClick={() => void revokeOthers()} disabled={(q.data?.items.length ?? 0) < 2}>
          <LogOut aria-hidden className="size-4" /> Alle anderen abmelden
        </Button>
      }
    >
      {msg ? <div className="mb-3"><Message tone={msg.tone}>{msg.text}</Message></div> : null}
      {q.isError ? (
        <ErrorState error={q.error} retry={() => void q.refetch()} />
      ) : (
        <DataTable caption="Aktive Sitzungen" columns={columns} rows={q.data?.items ?? []} rowKey="id" loading={q.isPending} dense />
      )}
    </Panel>
  );
}

export function SecurityTab() {
  return (
    <div className="flex flex-col gap-6">
      <TotpPanel />
      <PasswordPanel />
      <SessionsPanel />
    </div>
  );
}
