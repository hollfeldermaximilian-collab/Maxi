"use client";
/** Kleine Formularbausteine für die Einstellungsseite. */
import { Plus, X } from "lucide-react";
import { useEffect, useId, useState, type ReactNode } from "react";

import { Button, Input } from "@/components/ui";

export function SaveBar({
  onSave,
  onReset,
  saving,
  error,
  savedAt,
  disabled,
  dirty,
  label = "Speichern",
}: {
  onSave: () => void;
  onReset?: () => void;
  saving: boolean;
  error: string | null;
  savedAt: number | null;
  disabled?: boolean;
  dirty?: boolean;
  label?: string;
}) {
  const [hiddenFor, setHiddenFor] = useState<number | null>(null);
  useEffect(() => {
    if (!savedAt) return;
    const t = setTimeout(() => setHiddenFor(savedAt), 4000);
    return () => clearTimeout(t);
  }, [savedAt]);
  const showSaved = savedAt !== null && hiddenFor !== savedAt;
  return (
    <div className="flex flex-col gap-2 pt-2">
      {error ? (
        <p role="alert" className="rounded border border-down/40 bg-down-soft px-3 py-2 text-sm">
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="primary" onClick={onSave} loading={saving} disabled={disabled || dirty === false}>
          {label}
        </Button>
        {onReset ? (
          <Button variant="ghost" onClick={onReset} disabled={disabled || saving}>
            Auf Standard zurücksetzen
          </Button>
        ) : null}
        <span role="status" className="text-xs text-up">
          {showSaved ? "Gespeichert" : ""}
        </span>
      </div>
    </div>
  );
}

/** Liste kurzer Texte (Suchbegriffe, Subreddits …) mit Hinzufügen/Entfernen. */
export function StringListEditor({
  label,
  values,
  onChange,
  placeholder,
  disabled,
  prefix,
  max = 100,
}: {
  label: string;
  values: string[];
  onChange: (v: string[]) => void;
  placeholder?: string;
  disabled?: boolean;
  prefix?: string;
  max?: number;
}) {
  const id = useId();
  const [text, setText] = useState("");
  const add = () => {
    const v = text.trim();
    if (!v || values.includes(v) || values.length >= max) return;
    onChange([...values, v]);
    setText("");
  };
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-xs font-medium text-muted">
        {label}
      </label>
      {values.length ? (
        <ul className="flex flex-wrap gap-1.5">
          {values.map((v) => (
            <li key={v} className="inline-flex items-center gap-1 rounded border border-line bg-surface px-2 py-0.5 text-sm">
              {prefix}
              {v}
              <button
                type="button"
                aria-label={`${v} entfernen`}
                disabled={disabled}
                className="text-muted hover:text-down disabled:opacity-50"
                onClick={() => onChange(values.filter((x) => x !== v))}
              >
                <X className="size-3.5" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-faint">Noch keine Einträge.</p>
      )}
      <div className="flex max-w-md gap-2">
        <Input
          id={id}
          value={text}
          placeholder={placeholder}
          disabled={disabled}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add();
            }
          }}
        />
        <Button type="button" variant="secondary" onClick={add} disabled={disabled || !text.trim()} aria-label={`${label}: hinzufügen`}>
          <Plus className="size-4" aria-hidden />
        </Button>
      </div>
    </div>
  );
}

/** Zahleneingabe mit Einheit; leere Eingabe = keine Änderung. */
export function NumberInput({
  id,
  value,
  onChange,
  min,
  max,
  step,
  unit,
  disabled,
}: {
  id?: string;
  value: number | null | undefined;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
  unit?: ReactNode;
  disabled?: boolean;
}) {
  return (
    <span className="flex items-center gap-2">
      <Input
        id={id}
        type="number"
        inputMode="decimal"
        className="max-w-36 tabular-nums"
        value={value ?? ""}
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        onChange={(e) => {
          const n = e.target.value === "" ? NaN : Number(e.target.value);
          if (!Number.isNaN(n)) onChange(n);
        }}
      />
      {unit ? <span className="text-xs text-muted">{unit}</span> : null}
    </span>
  );
}

export function AdminOnlyNote() {
  return <p className="text-xs text-warn">Nur Administratoren können diese Einstellungen ändern.</p>;
}
