"use client";
/**
 * Benutzereinstellungen (GET/PUT /v1/me/prefs) mit localStorage-Fallback.
 * Global geteilt über den React-Query-Cache (QueryClientProvider = React-Context):
 * alle Komponenten sehen denselben Stand, Änderungen wirken sofort überall.
 * PUT sendet das vollständige, zusammengeführte Objekt (Schlüssel der obersten Ebene).
 * Bekannte Schlüssel: dashboard, theme, sources = {show, min_credibility}.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";

import { api } from "./api";

export type Prefs = Record<string, unknown>;
const LS_KEY = "mi-prefs";
export const PREFS_QUERY_KEY = ["/v1/me/prefs", "prefs"] as const;

type PrefsState = { prefs: Prefs; remote: boolean };

function readLocal(): Prefs {
  if (typeof window === "undefined") return {};
  try {
    return JSON.parse(window.localStorage.getItem(LS_KEY) ?? "{}") as Prefs;
  } catch {
    return {};
  }
}

function writeLocal(p: Prefs) {
  try {
    window.localStorage.setItem(LS_KEY, JSON.stringify(p));
  } catch {
    /* Speicher voll/gesperrt */
  }
}

export function unwrapPrefs(res: unknown): Prefs {
  if (res && typeof res === "object" && !Array.isArray(res)) {
    const r = res as Record<string, unknown>;
    if (r.prefs && typeof r.prefs === "object" && !Array.isArray(r.prefs)) return r.prefs as Prefs;
    return r as Prefs;
  }
  return {};
}

export function usePrefs(): {
  prefs: Prefs;
  loaded: boolean;
  remote: boolean;
  setPref: (key: string, value: unknown) => Promise<void>;
} {
  const qc = useQueryClient();
  const q = useQuery<PrefsState>({
    queryKey: PREFS_QUERY_KEY,
    queryFn: async () => {
      try {
        const res = await api<unknown>("/v1/me/prefs");
        const prefs = { ...readLocal(), ...unwrapPrefs(res) };
        writeLocal(prefs);
        return { prefs, remote: true };
      } catch {
        // Besucher (401) und Serverfehler: nur lokal gespeicherte Vorlieben dieses Browsers
        return { prefs: readLocal(), remote: false };
      }
    },
    staleTime: 60_000,
    retry: false,
  });
  const prefs = useMemo<Prefs>(() => q.data?.prefs ?? {}, [q.data]);
  const remote = q.data?.remote ?? false;
  const setPref = useCallback(
    async (key: string, value: unknown) => {
      const cur = qc.getQueryData<PrefsState>(PREFS_QUERY_KEY);
      const next = { ...(cur?.prefs ?? readLocal()), [key]: value };
      writeLocal(next);
      qc.setQueryData<PrefsState>(PREFS_QUERY_KEY, { prefs: next, remote: cur?.remote ?? false });
      if (cur?.remote) {
        try {
          await api("/v1/me/prefs", { method: "PUT", body: next });
        } catch {
          /* lokal bleibt gespeichert */
        }
      }
    },
    [qc],
  );
  return { prefs, loaded: q.isFetched, remote, setPref };
}

export function usePref<T>(key: string, fallback: T): [T, (v: T) => Promise<void>] {
  const { prefs, setPref } = usePrefs();
  const value = (prefs[key] as T | undefined) ?? fallback;
  const set = useCallback((v: T) => setPref(key, v), [key, setPref]);
  return [value, set];
}

export type SourcePrefs = { show: boolean; min_credibility: number };
const SOURCE_DEFAULT: SourcePrefs = { show: false, min_credibility: 0 };

/** Quellenanzeige auf Wunsch (CONTRACTS §10): Standard ausgeblendet. */
export function useSourcePrefs(): {
  showSources: boolean;
  setShowSources: (v: boolean) => void;
  minCredibility: number;
  setMinCredibility: (n: number) => void;
} {
  const [sp, setSp] = usePref<SourcePrefs>("sources", SOURCE_DEFAULT);
  const cur = { ...SOURCE_DEFAULT, ...(sp ?? {}) };
  return {
    showSources: Boolean(cur.show),
    setShowSources: (v: boolean) => void setSp({ ...cur, show: v }),
    minCredibility: Number(cur.min_credibility) || 0,
    setMinCredibility: (n: number) => void setSp({ ...cur, min_credibility: Math.max(0, Math.min(100, Math.round(n))) }),
  };
}
