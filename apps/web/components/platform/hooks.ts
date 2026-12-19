"use client";
/** Hilfen für Einstellungs- und Admin-Seiten (F-PLATFORM). */
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useMemo, useState } from "react";

import { api, ApiError, buildUrl, useApi, type QueryParams } from "@/lib/api";
import { isAdmin, useSession } from "@/lib/session";
import type { SettingResponse } from "@/lib/types/platform";

/** Lädt eine Einstellung und hält einen lokalen Entwurf; `save` sendet (Teil-)Objekte per PUT. */
export function useSetting<T>(key: string) {
  const qc = useQueryClient();
  const q = useApi<SettingResponse<T>>(`/v1/settings/${key}`);
  const [edited, setDraft] = useState<T | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);

  // Entwurf = lokale Änderungen, sonst eine Kopie des Serverstands (ohne setState im Effekt).
  const base = useMemo(() => (q.data ? structuredClone(q.data.value) : null), [q.data]);
  const draft = edited ?? base;

  const refresh = useCallback(async () => {
    await qc.invalidateQueries({ predicate: (x) => typeof x.queryKey[0] === "string" && (x.queryKey[0] as string).startsWith("/v1/settings") });
  }, [qc]);

  const save = useCallback(
    async (body: unknown) => {
      setSaving(true);
      setError(null);
      try {
        const r = await api<SettingResponse<T>>(`/v1/settings/${key}`, { method: "PUT", body });
        setDraft(structuredClone(r.value));
        setSavedAt(Date.now());
        await refresh();
        return true;
      } catch (e) {
        setError(validationText(e));
        return false;
      } finally {
        setSaving(false);
      }
    },
    [key, refresh],
  );

  const reset = useCallback(async () => {
    setSaving(true);
    setError(null);
    try {
      const r = await api<SettingResponse<T>>(`/v1/settings/${key}/reset`, { method: "POST" });
      setDraft(structuredClone(r.value));
      setSavedAt(Date.now());
      await refresh();
    } catch (e) {
      setError(validationText(e));
    } finally {
      setSaving(false);
    }
  }, [key, refresh]);

  return { query: q, value: q.data?.value ?? null, draft, setDraft, save, reset, saving, error, savedAt };
}

/** Lesbarer Fehlertext inkl. Validierungsdetails ({loc, msg}[] bzw. Liste von Texten). */
export function validationText(e: unknown): string {
  if (!(e instanceof ApiError)) return e instanceof Error ? e.message : "Unbekannter Fehler";
  if (e.status === 403 && e.code !== "zweiter_faktor_einrichten") return "Keine Berechtigung – nur für Administratoren.";
  const d = e.details;
  if (Array.isArray(d) && d.length) {
    const parts = d.slice(0, 5).map((x) => {
      if (typeof x === "string") return x;
      const o = x as { loc?: unknown[]; msg?: string };
      const loc = Array.isArray(o.loc) ? o.loc.filter((p) => p !== "body").join(".") : "";
      return `${loc ? loc + ": " : ""}${(o.msg ?? "").replace(/^Value error, /, "")}`;
    });
    return `${e.message}: ${parts.join(" · ")}`;
  }
  return e.message;
}

export function useCanAdmin(): boolean {
  return isAdmin(useSession());
}

/** Datei herunterladen (binär, z. B. ZIP-Export) – gleiche Herkunft, Cookie-Sitzung. */
export async function download(path: string, query?: QueryParams): Promise<void> {
  const res = await fetch(buildUrl(path, query), { credentials: "same-origin", cache: "no-store" });
  if (!res.ok) {
    let msg = `Fehler ${res.status}`;
    try {
      const j = (await res.json()) as { error?: { message?: string } };
      msg = j.error?.message ?? msg;
    } catch {
      /* kein JSON */
    }
    throw new ApiError(res.status, "download", msg);
  }
  const blob = await res.blob();
  const cd = res.headers.get("content-disposition") ?? "";
  const name = /filename="?([^";]+)"?/.exec(cd)?.[1] ?? "export";
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Text als Datei speichern (z. B. Wiederherstellungscodes). */
export function saveText(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
