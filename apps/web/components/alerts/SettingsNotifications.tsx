"use client";
/**
 * Benachrichtigungen (Slot für /einstellungen, auch auf /alerts): E-Mail (SMTP), Web-Push,
 * Ruhezeiten, Mindestprioritäten, Standardkanäle, Testnachricht.
 * Das SMTP-Passwort wird nur geschrieben (PUT /v1/settings/secrets/SMTP_PASSWORD), nie angezeigt.
 */
import { CheckCircle2, CircleAlert } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";

import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { Panel } from "@/components/ui/Panel";
import { Select } from "@/components/ui/Select";
import { ErrorState, Loading } from "@/components/ui/States";
import { Toggle } from "@/components/ui/Toggle";
import { api, errorMessage, useApi, useApiMutation } from "@/lib/api";
import type { AlertPriority, AlertSettings, AlertView, Channel, ChannelState, DeliverySettings } from "@/lib/types/alerts";

import { ChannelPicker, DeliveryBadge, PRIORITIES, PRIORITY_LABEL } from "./shared";

const PRIO_OPTIONS = PRIORITIES.map((p) => ({ value: p, label: `ab ${PRIORITY_LABEL[p]}` }));

export function SettingsNotifications() {
  const q = useApi<AlertSettings>("/v1/alerts/settings");
  if (q.isLoading) return <Loading rows={6} />;
  if (q.isError || !q.data) return <ErrorState error={q.error} retry={() => void q.refetch()} />;
  // Formular erst mit geladenen Daten initialisieren; Statusangaben (Kanäle) aktualisieren sich weiter über `data`
  return <NotificationsForm data={q.data} />;
}

function Status({ ch, extra }: { ch: ChannelState; extra?: ReactNode }) {
  if (!ch.enabled) return <span className="text-xs text-muted">Aus</span>;
  return ch.ready ? (
    <span className="inline-flex items-center gap-1 text-xs text-up">
      <CheckCircle2 className="size-3.5" aria-hidden /> Bereit{extra ? <span className="text-muted"> · {extra}</span> : null}
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 text-xs text-warn">
      <CircleAlert className="size-3.5" aria-hidden /> {ch.reason ?? "Nicht bereit"}
    </span>
  );
}

function NotificationsForm({ data }: { data: AlertSettings }) {
  const [form, setForm] = useState<DeliverySettings>(data.delivery);
  const [saved, setSaved] = useState(false);
  const save = useApiMutation<{ delivery: Partial<DeliverySettings> }, AlertSettings>("PUT", "/v1/alerts/settings", {
    invalidate: ["/v1/alerts/settings"],
  });
  const set = <K extends keyof DeliverySettings>(k: K, patch: Partial<DeliverySettings[K]>) =>
    setForm((f) => ({ ...f, [k]: { ...(f[k] as object), ...patch } }) as DeliverySettings);

  function submit(override?: Partial<DeliverySettings>) {
    setSaved(false);
    const next = { ...form, ...override };
    const { email, push, quiet_hours, default_channels } = next;
    save.mutate({ delivery: { email, push, quiet_hours, default_channels } }, { onSuccess: () => setSaved(true) });
  }

  return (
    <div className="space-y-6">
      <Panel title="E-Mail" actions={<Status ch={data.channels.email} extra={data.channels.email.to ? `an ${data.channels.email.to}` : undefined} />}>
        <div className="space-y-4">
          <Toggle checked={form.email.enabled} onChange={(v) => set("email", { enabled: v })} label="E-Mail-Benachrichtigungen" />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Empfänger" hint="Leer = E-Mail-Adresse Ihres Kontos">
              <Input type="email" value={form.email.to ?? ""} onChange={(e) => set("email", { to: e.target.value || null })} autoComplete="email" />
            </Field>
            <Field label="Mindestpriorität">
              <Select value={form.email.min_priority} onChange={(e) => set("email", { min_priority: e.target.value as AlertPriority })} options={PRIO_OPTIONS} />
            </Field>
            <Field label="SMTP-Server" hint={!form.email.smtp_host && data.smtp.host ? `Aus Umgebung: ${data.smtp.host}` : undefined}>
              <Input value={form.email.smtp_host ?? ""} onChange={(e) => set("email", { smtp_host: e.target.value || null })} placeholder="smtp.beispiel.de" />
            </Field>
            <Field label="Port" hint="587 (STARTTLS) oder 465 (TLS)">
              <Input
                inputMode="numeric"
                value={form.email.smtp_port ?? ""}
                onChange={(e) => set("email", { smtp_port: e.target.value ? Number(e.target.value.replace(/\D/g, "")) || null : null })}
                placeholder={String(data.smtp.port)}
              />
            </Field>
            <Field label="Benutzername">
              <Input value={form.email.smtp_user ?? ""} onChange={(e) => set("email", { smtp_user: e.target.value || null })} autoComplete="off" />
            </Field>
            <Field label="Absender">
              <Input value={form.email.smtp_from ?? ""} onChange={(e) => set("email", { smtp_from: e.target.value || null })} placeholder="alerts@beispiel.de" />
            </Field>
          </div>
          <Toggle
            checked={form.email.smtp_starttls ?? data.smtp.starttls}
            onChange={(v) => set("email", { smtp_starttls: v })}
            label="STARTTLS verwenden"
            description="Bei Port 465 wird immer direkt verschlüsselt."
          />
          <SmtpPassword passwordSet={data.channels.email.password_set} />
        </div>
      </Panel>

      <PushPanel data={data} enabled={form.push.enabled} minPriority={form.push.min_priority}
        onEnabled={(v) => {
          set("push", { enabled: v });
          submit({ push: { ...form.push, enabled: v } });
        }}
        onMinPriority={(p) => set("push", { min_priority: p })}
      />

      <Panel title="Ruhezeiten" actions={data.quiet_now ? <Badge tone="info">Ruhezeit aktiv</Badge> : null}>
        <div className="space-y-4">
          <Toggle
            checked={form.quiet_hours.enabled}
            onChange={(v) => set("quiet_hours", { enabled: v })}
            label="Ruhezeiten"
            description="In dieser Zeit nur interne Benachrichtigung; E-Mail und Push werden unterdrückt."
          />
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Von">
              <Input type="time" value={form.quiet_hours.start} onChange={(e) => set("quiet_hours", { start: e.target.value })} />
            </Field>
            <Field label="Bis">
              <Input type="time" value={form.quiet_hours.end} onChange={(e) => set("quiet_hours", { end: e.target.value })} />
            </Field>
            <Field label="Zeitzone">
              <Input value={form.quiet_hours.timezone} onChange={(e) => set("quiet_hours", { timezone: e.target.value })} />
            </Field>
          </div>
          <Toggle
            checked={form.quiet_hours.allow_critical}
            onChange={(v) => set("quiet_hours", { allow_critical: v })}
            label="Kritische Alarme trotzdem zustellen"
          />
        </div>
      </Panel>

      <Panel title="Standardkanäle">
        <Field label="Für Frühwarnungen, Daten- und Systemmeldungen ohne eigene Regel">
          <ChannelPicker value={form.default_channels} onChange={(v) => setForm((f) => ({ ...f, default_channels: v }))} />
        </Field>
      </Panel>

      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={() => submit()} loading={save.isPending}>
          Benachrichtigungen speichern
        </Button>
        {save.error ? (
          <span role="alert" className="text-sm text-down">
            {errorMessage(save.error)}
          </span>
        ) : saved ? (
          <span role="status" className="text-sm text-up">
            Gespeichert.
          </span>
        ) : null}
      </div>

      <TestMessage channels={data.channels} />
    </div>
  );
}

function SmtpPassword({ passwordSet }: { passwordSet: boolean }) {
  const [pw, setPw] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const m = useApiMutation<{ value: string | null }>("PUT", "/v1/settings/secrets/SMTP_PASSWORD", { invalidate: ["/v1/alerts/settings"] });
  return (
    <Field label="SMTP-Passwort" hint={passwordSet ? "Gespeichert (verschlüsselt). Zum Ändern neu eingeben." : "Noch nicht gespeichert."}>
      <div className="flex flex-wrap gap-2">
        <Input type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" className="max-w-xs" />
        <Button
          type="button"
          variant="secondary"
          disabled={!pw}
          loading={m.isPending}
          onClick={() =>
            m.mutate(
              { value: pw },
              {
                onSuccess: () => {
                  setPw("");
                  setMsg("Passwort gespeichert.");
                },
                onError: (e) => setMsg(errorMessage(e)),
              },
            )
          }
        >
          Passwort speichern
        </Button>
        {passwordSet ? (
          <Button type="button" variant="ghost" onClick={() => m.mutate({ value: null }, { onSuccess: () => setMsg("Passwort entfernt.") })}>
            Entfernen
          </Button>
        ) : null}
      </div>
      {msg ? <p className="mt-1 text-xs text-muted" role="status">{msg}</p> : null}
    </Field>
  );
}

// --------------------------------------------------------------------------- Web-Push
function b64ToUint8(b64: string): Uint8Array<ArrayBuffer> {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function pushSupported(): boolean {
  return typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

async function currentSubscription(): Promise<PushSubscription | null> {
  if (!pushSupported()) return null;
  const reg = await navigator.serviceWorker.getRegistration("/");
  return reg ? reg.pushManager.getSubscription() : null;
}

async function subscribeThisDevice(): Promise<void> {
  if (!pushSupported()) throw new Error("Dieser Browser unterstützt keine Push-Benachrichtigungen.");
  if (!window.isSecureContext) throw new Error("Push erfordert HTTPS.");
  const perm = await Notification.requestPermission();
  if (perm !== "granted") throw new Error("Benachrichtigungen wurden im Browser nicht erlaubt.");
  const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
  await navigator.serviceWorker.ready;
  const { public_key } = await api<{ public_key: string }>("/v1/alerts/push/public-key");
  const existing = await reg.pushManager.getSubscription();
  const sub = existing ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToUint8(public_key) }));
  const json = sub.toJSON();
  await api("/v1/alerts/push/subscription", {
    method: "POST",
    body: { endpoint: json.endpoint, keys: { p256dh: json.keys?.p256dh, auth: json.keys?.auth } },
  });
}

async function unsubscribeThisDevice(): Promise<void> {
  const sub = await currentSubscription();
  if (!sub) return;
  await api("/v1/alerts/push/subscription", { method: "DELETE", body: { endpoint: sub.endpoint } });
  await sub.unsubscribe();
}

function PushPanel({
  data,
  enabled,
  minPriority,
  onEnabled,
  onMinPriority,
}: {
  data: AlertSettings;
  enabled: boolean;
  minPriority: AlertPriority;
  onEnabled: (v: boolean) => void;
  onMinPriority: (p: AlertPriority) => void;
}) {
  const [device, setDevice] = useState<"unbekannt" | "angemeldet" | "nicht_angemeldet" | "nicht_unterstuetzt">("unbekannt");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    if (!pushSupported()) {
      queueMicrotask(() => alive && setDevice("nicht_unterstuetzt"));
      return;
    }
    currentSubscription()
      .then((s) => alive && setDevice(s ? "angemeldet" : "nicht_angemeldet"))
      .catch(() => alive && setDevice("nicht_angemeldet"));
    return () => {
      alive = false;
    };
  }, []);

  async function run(fn: () => Promise<void>, next: typeof device) {
    setBusy(true);
    setErr(null);
    try {
      await fn();
      setDevice(next);
    } catch (e) {
      setErr(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel title="Web-Push" actions={<Status ch={data.channels.push} extra={`${data.channels.push.subscriptions} Gerät(e)`} />}>
      <div className="space-y-4">
        <Toggle checked={enabled} onChange={onEnabled} label="Push-Benachrichtigungen" description="Erfordert HTTPS und die Erlaubnis des Browsers." />
        <Field label="Mindestpriorität">
          <Select value={minPriority} onChange={(e) => onMinPriority(e.target.value as AlertPriority)} options={PRIO_OPTIONS} className="max-w-xs" />
        </Field>
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <span className="text-muted">
            Dieses Gerät:{" "}
            {device === "angemeldet"
              ? "angemeldet"
              : device === "nicht_unterstuetzt"
                ? "nicht unterstützt"
                : device === "nicht_angemeldet"
                  ? "nicht angemeldet"
                  : "…"}
          </span>
          {device === "nicht_angemeldet" ? (
            <Button size="sm" variant="secondary" loading={busy} onClick={() => void run(subscribeThisDevice, "angemeldet")}>
              Dieses Gerät anmelden
            </Button>
          ) : null}
          {device === "angemeldet" ? (
            <Button size="sm" variant="ghost" loading={busy} onClick={() => void run(unsubscribeThisDevice, "nicht_angemeldet")}>
              Dieses Gerät abmelden
            </Button>
          ) : null}
        </div>
        {err ? (
          <p role="alert" className="text-sm text-down">
            {err}
          </p>
        ) : null}
      </div>
    </Panel>
  );
}

// --------------------------------------------------------------------------- Testnachricht
function TestMessage({ channels }: { channels: AlertSettings["channels"] }) {
  const [chosen, setChosen] = useState<Channel[]>(
    (["email", "push"] as Channel[]).filter((c) => channels[c].enabled),
  );
  const m = useApiMutation<{ channels: Channel[] }, AlertView>("POST", "/v1/alerts/test", { invalidate: ["/v1/alerts"] });
  return (
    <Panel title="Testnachricht">
      <div className="space-y-3">
        <p className="text-sm text-muted">Sendet sofort eine Testnachricht über die gewählten Kanäle (auch während der Ruhezeit).</p>
        <ChannelPicker value={chosen} onChange={setChosen} />
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="secondary" loading={m.isPending} onClick={() => m.mutate({ channels: ["intern", ...chosen] })}>
            Testnachricht senden
          </Button>
          {m.error ? <span className="text-sm text-down">{errorMessage(m.error)}</span> : null}
        </div>
        {m.data ? (
          <div className="flex flex-wrap gap-2" role="status" aria-label="Ergebnis der Testnachricht">
            {m.data.deliveries.map((d) => (
              <DeliveryBadge key={d.id} d={d} />
            ))}
          </div>
        ) : null}
      </div>
    </Panel>
  );
}
