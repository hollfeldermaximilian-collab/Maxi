"use client";
/** Formular für Alarmregeln (anlegen über POST /v1/alerts, ändern über PUT /v1/alerts/rules/{id}). */
import { useState, type FormEvent } from "react";

import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { ErrorState, Loading } from "@/components/ui/States";
import { Textarea } from "@/components/ui/Textarea";
import { Toggle } from "@/components/ui/Toggle";
import { errorMessage, useApiMutation } from "@/lib/api";
import type { AlertPriority, Channel, Direction, RuleKind, RuleObservation, RuleView } from "@/lib/types/alerts";

import {
  ChannelPicker,
  directionLabel,
  InstrumentSearch,
  isManaged,
  numInput,
  parseNum,
  PRIORITIES,
  PRIORITY_LABEL,
  RULE_KIND_ORDER,
  useRulesMeta,
} from "./shared";

type Picked = { id: number; ticker: string; name?: string | null } | null;
export type RuleSaved = RuleView & { observation?: RuleObservation };

const WINDOWS = [
  { value: "", label: "seit Vortagesschluss" },
  { value: "15", label: "15 Minuten" },
  { value: "60", label: "1 Stunde" },
  { value: "240", label: "4 Stunden" },
  { value: "1440", label: "1 Tag" },
  { value: "7200", label: "5 Tage" },
];

export function RuleForm({
  instrument,
  rule,
  defaultKind = "price_cross",
  onDone,
  onCancel,
}: {
  instrument?: Picked;
  rule?: RuleView;
  defaultKind?: RuleKind;
  onDone: (r: RuleSaved) => void;
  onCancel: () => void;
}) {
  const meta = useRulesMeta();
  const editing = Boolean(rule);
  const managed = rule ? isManaged(rule) : false;
  const [inst, setInst] = useState<Picked>(
    rule?.instrument_id ? { id: rule.instrument_id, ticker: rule.ticker ?? `#${rule.instrument_id}`, name: rule.name } : (instrument ?? null),
  );
  const [kind, setKind] = useState<RuleKind>(rule?.kind ?? defaultKind);
  const [threshold, setThreshold] = useState(numInput(rule?.threshold));
  const [direction, setDirection] = useState<Direction | "">(rule?.direction ?? "");
  const [windowMin, setWindowMin] = useState(rule?.window_minutes ? String(rule.window_minutes) : "");
  const [hysteresis, setHysteresis] = useState(numInput(rule?.hysteresis));
  const [cooldown, setCooldown] = useState(String(rule?.cooldown_minutes ?? 60));
  const [priority, setPriority] = useState<AlertPriority>(rule?.priority ?? "normal");
  const [channels, setChannels] = useState<Channel[]>(rule?.channels ?? ["intern"]);
  const [note, setNote] = useState(rule?.note ?? "");
  const [fireIfMet, setFireIfMet] = useState(Boolean(rule?.params?.fire_if_already_met));
  const [signalKinds, setSignalKinds] = useState((rule?.params?.kinds ?? []).join(", "));
  const [localError, setLocalError] = useState<string | null>(null);

  const create = useApiMutation<Record<string, unknown>, RuleSaved>("POST", "/v1/alerts", { invalidate: ["/v1/alerts", "/v1/watchlists"] });
  const update = useApiMutation<Record<string, unknown>, RuleSaved>("PUT", `/v1/alerts/rules/${rule?.id ?? 0}`, {
    invalidate: ["/v1/alerts", "/v1/watchlists"],
  });
  const m = editing ? update : create;

  if (meta.isLoading) return <Loading rows={4} />;
  if (meta.isError || !meta.data) return <ErrorState error={meta.error} retry={() => void meta.refetch()} />;
  const km = meta.data.kinds[kind];
  const dirs = km?.directions ?? ["both"];
  const dir: Direction = (direction && dirs.includes(direction) ? direction : dirs[0]) as Direction;

  function submit(e: FormEvent) {
    e.preventDefault();
    setLocalError(null);
    const thr = parseNum(threshold);
    const hy = parseNum(hysteresis);
    const cd = parseNum(cooldown);
    if (!inst) return setLocalError("Bitte ein Instrument wählen.");
    if (km?.threshold_label && threshold.trim() && thr === null) return setLocalError(`${km.threshold_label}: Zahl erwartet.`);
    if (kind === "price_cross" && thr === null) return setLocalError("Bitte eine Kursschwelle angeben.");
    if (hysteresis.trim() && hy === null) return setLocalError("Hysterese: Zahl erwartet.");
    if (cd === null || cd < 0) return setLocalError("Abkühlzeit: Minuten ≥ 0 angeben.");
    const params: Record<string, unknown> = {};
    if (kind === "price_cross" && fireIfMet) params.fire_if_already_met = true;
    if (kind === "technical_signal") {
      const ks = signalKinds.split(",").map((s) => s.trim()).filter(Boolean);
      if (ks.length) params.kinds = ks;
    }
    const body: Record<string, unknown> = managed
      ? { priority, channels, cooldown_minutes: Math.round(cd), note: note || null }
      : {
          threshold: km?.threshold_label ? thr : null,
          direction: dir,
          window_minutes: km?.window && windowMin ? Number(windowMin) : null,
          hysteresis: km?.hysteresis ? hy : null,
          cooldown_minutes: Math.round(cd),
          priority,
          channels,
          note: note || null,
          params,
        };
    if (!editing) Object.assign(body, { kind, instrument_id: inst.id });
    m.mutate(body, { onSuccess: (r) => onDone(r) });
  }

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      {managed ? (
        <p className="rounded-md border border-line px-3 py-2 text-xs text-muted">
          Diese Regel wird von einer Watchlist verwaltet. Schwelle und Art ändern Sie in der Watchlist; hier sind Priorität,
          Kanäle, Abkühlzeit und Notiz änderbar.
        </p>
      ) : null}
      <Field label="Instrument" required>
        {editing || instrument ? (
          <div className="flex h-9 items-center rounded-md border border-line px-3 text-sm">
            <span className="font-medium">{inst?.ticker}</span>
            {inst?.name ? <span className="ml-2 truncate text-muted">{inst.name}</span> : null}
          </div>
        ) : (
          <InstrumentSearch value={inst} onChange={setInst} autoFocus />
        )}
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Art">
          <Select
            value={kind}
            disabled={editing}
            onChange={(e) => {
              const k = e.target.value as RuleKind;
              setKind(k);
              const d = meta.data!.kinds[k]?.default_threshold;
              setThreshold(numInput(d));
              setDirection("");
            }}
            options={RULE_KIND_ORDER.filter((k) => meta.data!.kinds[k]).map((k) => ({ value: k, label: meta.data!.kinds[k].label }))}
          />
        </Field>
        {dirs.length > 1 ? (
          <Field label="Richtung">
            <Select
              value={dir}
              disabled={managed}
              onChange={(e) => setDirection(e.target.value as Direction)}
              options={dirs.map((d) => ({ value: d, label: directionLabel(kind, d) }))}
            />
          </Field>
        ) : null}
        {km?.threshold_label ? (
          <Field label={km.threshold_label} hint={km.unit === "price" ? "In Handelswährung" : undefined}>
            <Input inputMode="decimal" value={threshold} onChange={(e) => setThreshold(e.target.value)} disabled={managed} />
          </Field>
        ) : null}
        {km?.window ? (
          <Field label="Zeitfenster" hint="Vergleich mit dem Kurs vor diesem Zeitraum (Kerzen)">
            <Select value={windowMin} onChange={(e) => setWindowMin(e.target.value)} options={WINDOWS} disabled={managed} />
          </Field>
        ) : null}
        {km?.hysteresis ? (
          <Field label="Hysterese" hint="Abstand, um den der Wert zurückkehren muss, bevor erneut ausgelöst wird">
            <Input inputMode="decimal" value={hysteresis} onChange={(e) => setHysteresis(e.target.value)} placeholder="0" disabled={managed} />
          </Field>
        ) : null}
        <Field label="Abkühlzeit (Minuten)" hint="Mindestabstand zwischen zwei Alarmen dieser Regel">
          <Input inputMode="numeric" value={cooldown} onChange={(e) => setCooldown(e.target.value)} />
        </Field>
        <Field label="Priorität">
          <Select value={priority} onChange={(e) => setPriority(e.target.value as AlertPriority)} options={PRIORITIES.map((p) => ({ value: p, label: PRIORITY_LABEL[p] }))} />
        </Field>
      </div>
      {kind === "technical_signal" && !managed ? (
        <Field label="Signalarten (optional)" hint="Kommagetrennt, z. B. macd_cross, golden_cross – leer = alle bestätigten Signale">
          <Input value={signalKinds} onChange={(e) => setSignalKinds(e.target.value)} />
        </Field>
      ) : null}
      {kind === "price_cross" && !managed ? (
        <Toggle
          checked={fireIfMet}
          onChange={setFireIfMet}
          label="Sofort melden, wenn die Bedingung bereits erfüllt ist"
          description="Sonst wird erst beim nächsten Kreuzen der Schwelle ausgelöst."
        />
      ) : null}
      <Field label="Kanäle" hint="Zustellung zusätzlich nach Ihren Benachrichtigungseinstellungen (Mindestpriorität, Ruhezeiten)">
        <ChannelPicker value={channels} onChange={setChannels} />
      </Field>
      <Field label="Notiz">
        <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} />
      </Field>
      <p className="text-xs text-muted">
        Ausgewertet werden nur gültige, aktuelle Daten. Veraltete oder fehlende Kurse lösen keinen Marktalarm aus, sondern
        werden als Datenhinweis gemeldet. Nachrichten zählen nur von seriösen Quellen.
      </p>
      {localError || m.error ? (
        <p role="alert" className="text-sm text-down">
          {localError ?? errorMessage(m.error)}
        </p>
      ) : null}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onCancel}>
          Abbrechen
        </Button>
        <Button type="submit" loading={m.isPending}>
          {editing ? "Speichern" : "Regel anlegen"}
        </Button>
      </div>
    </form>
  );
}
