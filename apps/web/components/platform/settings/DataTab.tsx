"use client";
/** Daten: DSGVO-Export (ZIP/JSON) und Löschung mit Passwortbestätigung. */
import { Download, Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";

import { Button, Dialog, Field, Input, Panel, Segmented } from "@/components/ui";
import { api } from "@/lib/api";

import { download, validationText } from "../hooks";

function ExportPanel() {
  const [busy, setBusy] = useState<"zip" | "json" | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const run = async (format: "zip" | "json") => {
    setBusy(format);
    setErr(null);
    try {
      await download("/v1/me/export", { format });
    } catch (e) {
      setErr(validationText(e));
    } finally {
      setBusy(null);
    }
  };
  return (
    <Panel title="Datenexport">
      <div className="flex max-w-2xl flex-col gap-3 pb-4">
        <p className="text-sm text-muted">
          Exportiert alle zu Ihrem Konto gespeicherten Daten (Profil, Einstellungen, Portfolios, Watchlists, Alarme,
          Notizen, Sicherheitsprotokoll). Nicht enthalten: Passwort-Hash, Zwei-Faktor-Geheimnis, Wiederherstellungscodes
          und API-Schlüssel.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" loading={busy === "zip"} disabled={busy !== null} onClick={() => void run("zip")}>
            <Download className="size-4" aria-hidden /> ZIP herunterladen
          </Button>
          <Button variant="secondary" loading={busy === "json"} disabled={busy !== null} onClick={() => void run("json")}>
            <Download className="size-4" aria-hidden /> JSON herunterladen
          </Button>
        </div>
        {err ? <p role="alert" className="text-sm text-down">{err}</p> : null}
      </div>
    </Panel>
  );
}

function DeletePanel() {
  const [open, setOpen] = useState(false);
  const [scope, setScope] = useState<"daten" | "konto">("daten");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const close = () => {
    setOpen(false);
    setPassword("");
    setConfirm("");
    setErr(null);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      await api("/v1/me/delete", { method: "POST", body: { password, confirm: confirm.trim(), scope } });
      if (scope === "konto") {
        // Vollständiges Neuladen: verwirft Sitzung und Abfrage-Cache des gelöschten Kontos
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination
        window.location.assign("/");
        return;
      }
      close();
      setDone("Ihre persönlichen Daten wurden gelöscht.");
    } catch (e2) {
      setErr(validationText(e2));
    } finally {
      setBusy(false);
    }
  };

  const confirmOk = ["LÖSCHEN", "LOESCHEN"].includes(confirm.trim().toUpperCase());

  return (
    <Panel title="Daten löschen">
      <div className="flex max-w-2xl flex-col gap-3 pb-4">
        <p className="text-sm text-muted">
          <strong className="text-fg">Persönliche Daten löschen</strong> entfernt Portfolios, Transaktionen, Watchlists,
          Alarme, Notizen und Präferenzen; das Konto bleibt bestehen. <strong className="text-fg">Konto löschen</strong>{" "}
          entfernt zusätzlich das Konto selbst (Art. 17 DSGVO). Beim Löschen des Kontos werden Sicherheitsprotokolle
          anonymisiert. Vorher einen Export erstellen (Art. 20 DSGVO).
        </p>
        {done ? <p role="status" className="text-sm text-up">{done}</p> : null}
        <div>
          <Button variant="danger" onClick={() => setOpen(true)}>
            <Trash2 className="size-4" aria-hidden /> Löschen …
          </Button>
        </div>
      </div>
      <Dialog open={open} onClose={close} title="Daten endgültig löschen" size="sm">
        <form onSubmit={submit} className="flex flex-col gap-3">
          <Segmented
            ariaLabel="Umfang der Löschung"
            value={scope}
            onChange={setScope}
            options={[
              { value: "daten", label: "Persönliche Daten" },
              { value: "konto", label: "Konto und Daten" },
            ]}
          />
          <p className="text-sm text-down">Dieser Vorgang kann nicht rückgängig gemacht werden.</p>
          <Field label="Passwort" htmlFor="del-pw">
            <Input id="del-pw" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          <Field label="Zur Bestätigung LÖSCHEN eingeben" htmlFor="del-confirm">
            <Input id="del-confirm" autoComplete="off" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
          </Field>
          {err ? <p role="alert" className="text-sm text-down">{err}</p> : null}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={close}>
              Abbrechen
            </Button>
            <Button type="submit" variant="danger" loading={busy} disabled={!password || !confirmOk}>
              Endgültig löschen
            </Button>
          </div>
        </form>
      </Dialog>
    </Panel>
  );
}

export function DataTab() {
  return (
    <div className="flex flex-col gap-6">
      <ExportPanel />
      <DeletePanel />
    </div>
  );
}
