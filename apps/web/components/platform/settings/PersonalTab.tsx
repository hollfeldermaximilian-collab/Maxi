"use client";
/** Persönliches: Profil, Anlegerprofil (Präferenzen) und Impressumsangaben. */
import { useState } from "react";

import { Button, ErrorState, Field, Input, KeyValue, Loading, Panel, Segmented, Textarea } from "@/components/ui";
import { api, useApi } from "@/lib/api";
import { fmtDateTime } from "@/lib/format";
import { usePrefs } from "@/lib/prefs";
import type { LegalInfo, Profile } from "@/lib/types/platform";

import { useCanAdmin, useSetting, validationText } from "../hooks";
import { AdminOnlyNote, SaveBar, StringListEditor } from "./fields";

const HORIZONS = [
  { id: "1d", label: "1 Tag" },
  { id: "1w", label: "1 Woche" },
  { id: "1m", label: "1 Monat" },
  { id: "3m", label: "3 Monate" },
  { id: "6m", label: "6 Monate" },
  { id: "1y", label: "1 Jahr" },
  { id: "5y", label: "5 Jahre" },
];

const ROLES: Record<string, string> = { owner: "Eigentümer", admin: "Administrator", user: "Nutzer", viewer: "Nur lesen" };

function ProfilePanel() {
  const q = useApi<Profile>("/v1/me");
  const [emailEdit, setEmail] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  if (q.isPending) return <Panel title="Profil"><Loading rows={3} /></Panel>;
  if (q.isError) return <Panel title="Profil"><ErrorState error={q.error} retry={() => void q.refetch()} /></Panel>;
  const p = q.data;
  const email = emailEdit ?? p.email ?? "";
  return (
    <Panel title="Profil">
      <div className="flex max-w-2xl flex-col gap-4 pb-4">
        <KeyValue
          items={[
            { label: "Benutzername", value: p.username },
            { label: "Rolle", value: ROLES[p.role] ?? p.role },
            { label: "E-Mail bestätigt", value: p.email_verified ? "ja" : "nein" },
            { label: "Letzte Anmeldung", value: fmtDateTime(p.last_login_at) },
            { label: "Passwort geändert", value: fmtDateTime(p.password_changed_at) },
          ]}
        />
        <form
          className="flex flex-col gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setMsg(null);
            setErr(null);
            try {
              const r = await api<{ pending_email?: boolean; message?: string }>("/v1/me", { method: "PUT", body: { email: email.trim() || null } });
              setMsg(r?.pending_email ? (r.message ?? "Bestätigungslink an die neue Adresse gesendet.") : "Gespeichert");
              void q.refetch();
            } catch (e2) {
              setErr(validationText(e2));
            } finally {
              setBusy(false);
            }
          }}
        >
          <Field
            label="E-Mail-Adresse"
            htmlFor="me-email"
            hint="Für Bestätigungslinks, Passwort-Zurücksetzen und Alarme. Eine neue Adresse gilt erst nach Bestätigung."
            error={err ?? undefined}
          >
            <Input id="me-email" type="email" autoComplete="email" className="max-w-sm" value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <div className="flex items-center gap-2">
            <Button type="submit" variant="secondary" loading={busy}>
              Speichern
            </Button>
            <span role="status" className="text-xs text-up">{msg ?? ""}</span>
          </div>
        </form>
        <p className="text-xs text-faint">Der Benutzername kann nicht geändert werden.</p>
      </div>
    </Panel>
  );
}

function InvestorPanel() {
  const { prefs, loaded, remote, setPref } = usePrefs();
  const [notesEdit, setNotes] = useState<string | null>(null);
  const [notesSaved, setNotesSaved] = useState(false);
  if (!loaded) return <Panel title="Anlegerprofil"><Loading rows={3} /></Panel>;
  const notes = notesEdit ?? (typeof prefs.notes === "string" ? prefs.notes : "");
  const risk = (prefs.risk_tolerance as string | null) ?? "";
  const horizons = Array.isArray(prefs.horizons) ? (prefs.horizons as string[]) : [];
  const sectors = Array.isArray(prefs.preferred_sectors) ? (prefs.preferred_sectors as string[]) : [];
  const strategies = Array.isArray(prefs.strategies) ? (prefs.strategies as string[]) : [];
  return (
    <Panel title="Anlegerprofil">
      <div className="flex max-w-2xl flex-col gap-5 pb-4">
        <p className="text-sm text-muted">
          Diese Angaben helfen, Ideen und Analysen nach Ihren Vorlieben zu sortieren und Risiken passend hervorzuheben.
          Sie ersetzen keine Geeignetheitsprüfung und machen aus den Inhalten keine Anlageberatung.
        </p>
        {!remote ? <p className="text-xs text-warn">Server nicht erreichbar – Änderungen werden vorerst nur lokal gespeichert.</p> : null}
        <Field label="Risikobereitschaft" htmlFor="risk">
          <Segmented
            ariaLabel="Risikobereitschaft"
            value={risk || "keine"}
            onChange={(v) => void setPref("risk_tolerance", v === "keine" ? null : v)}
            options={[
              { value: "keine", label: "keine Angabe" },
              { value: "niedrig", label: "niedrig" },
              { value: "mittel", label: "mittel" },
              { value: "hoch", label: "hoch" },
            ]}
          />
        </Field>
        <fieldset>
          <legend className="mb-1.5 text-xs font-medium text-muted">Anlagehorizonte</legend>
          <div className="flex flex-wrap gap-1.5">
            {HORIZONS.map((h) => {
              const on = horizons.includes(h.id);
              return (
                <button
                  key={h.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => void setPref("horizons", on ? horizons.filter((x) => x !== h.id) : HORIZONS.map((x) => x.id).filter((x) => x === h.id || horizons.includes(x)))}
                  className={
                    on
                      ? "rounded border border-accent bg-accent-soft px-2.5 py-1 text-sm text-fg"
                      : "rounded border border-line px-2.5 py-1 text-sm text-muted hover:text-fg"
                  }
                >
                  {h.label}
                </button>
              );
            })}
          </div>
        </fieldset>
        <StringListEditor label="Bevorzugte Sektoren" values={sectors} onChange={(v) => void setPref("preferred_sectors", v)} placeholder="z. B. Gesundheit" max={50} />
        <StringListEditor label="Bevorzugte Strategien" values={strategies} onChange={(v) => void setPref("strategies", v)} placeholder="z. B. Dividende, Value" max={50} />
        <Field label="Persönliche Notizen" htmlFor="notes" hint="Nur für Sie sichtbar; Teil des Datenexports.">
          <Textarea id="notes" rows={4} maxLength={20000} value={notes} onChange={(e) => { setNotes(e.target.value); setNotesSaved(false); }} />
        </Field>
        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            onClick={async () => {
              await setPref("notes", notes);
              setNotesSaved(true);
            }}
          >
            Notizen speichern
          </Button>
          <span role="status" className="text-xs text-up">{notesSaved ? "Gespeichert" : ""}</span>
        </div>
      </div>
    </Panel>
  );
}

function LegalPanel() {
  const canAdmin = useCanAdmin();
  const s = useSetting<LegalInfo>("legal");
  if (!canAdmin) return null;
  if (s.query.isPending) return <Panel title="Impressum"><Loading rows={3} /></Panel>;
  if (s.query.isError) return <Panel title="Impressum"><ErrorState error={s.query.error} retry={() => void s.query.refetch()} /></Panel>;
  const d = s.draft;
  if (!d) return null;
  const set = (p: Partial<LegalInfo>) => s.setDraft({ ...d, ...p });
  return (
    <Panel title="Impressum (Betreiberangaben)" actions={<a href="/rechtliches/impressum" className="text-xs text-accent hover:underline">Vorschau</a>}>
      <div className="flex max-w-2xl flex-col gap-3 pb-4">
        <p className="text-xs text-faint">Diese Angaben erscheinen öffentlich unter /rechtliches/impressum. Leere Felder werden als Lücke angezeigt.</p>
        {!canAdmin ? <AdminOnlyNote /> : null}
        <Field label="Name bzw. Betreiber" htmlFor="lg-name"><Input id="lg-name" value={d.operator_name ?? ""} onChange={(e) => set({ operator_name: e.target.value })} /></Field>
        <Field label="Anschrift" htmlFor="lg-addr"><Textarea id="lg-addr" rows={3} value={d.address ?? ""} onChange={(e) => set({ address: e.target.value })} /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="E-Mail" htmlFor="lg-mail"><Input id="lg-mail" type="email" value={d.email ?? ""} onChange={(e) => set({ email: e.target.value })} /></Field>
          <Field label="Telefon (optional)" htmlFor="lg-tel"><Input id="lg-tel" value={d.phone ?? ""} onChange={(e) => set({ phone: e.target.value })} /></Field>
        </div>
        <Field label="Inhaltlich verantwortlich (optional)" htmlFor="lg-resp"><Input id="lg-resp" value={d.responsible ?? ""} onChange={(e) => set({ responsible: e.target.value })} /></Field>
        <Field label="Weitere Hinweise (optional)" htmlFor="lg-note"><Textarea id="lg-note" rows={3} value={d.note ?? ""} onChange={(e) => set({ note: e.target.value })} /></Field>
        <SaveBar onSave={() => void s.save(d)} saving={s.saving} error={s.error} savedAt={s.savedAt} />
      </div>
    </Panel>
  );
}

export function PersonalTab() {
  return (
    <div className="flex flex-col gap-6">
      <ProfilePanel />
      <InvestorPanel />
      <LegalPanel />
    </div>
  );
}
