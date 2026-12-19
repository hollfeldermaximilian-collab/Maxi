"use client";
/**
 * API-Client (Vertrag docs/CONTRACTS.md §6).
 * - path beginnt mit "/v1/…" und wird als "/api/v1/…" (gleiche Herkunft) aufgerufen.
 * - Zustandsändernde Anfragen senden X-CSRF-Token aus dem Cookie mi_csrf.
 * - 401 außerhalb von /v1/auth/* leitet nur auf persönlichen bzw. Eigentümer-Seiten zur Anmeldung weiter;
 *   öffentliche Seiten bleiben für Besucher sichtbar (der Fehler geht an den Aufrufer).
 * - Fehler kommen als ApiError({status, code, message, details}).
 */
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
  type UseMutationResult,
  type UseQueryResult,
} from "@tanstack/react-query";

import { accessFor } from "./access";

export type QueryParams = Record<string, string | number | boolean | null | undefined>;
type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export class ApiError extends Error {
  status: number;
  code: string;
  details?: unknown;
  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const API_PREFIX = "/api";
export const CSRF_COOKIE = "mi_csrf";
export const CSRF_HEADER = "X-CSRF-Token";

export function readCookie(name: string): string | null {
  if (typeof document === "undefined") return null;
  const m = document.cookie.split("; ").find((c) => c.startsWith(name + "="));
  return m ? decodeURIComponent(m.slice(name.length + 1)) : null;
}

export function buildUrl(path: string, query?: QueryParams): string {
  if (!path.startsWith("/")) path = "/" + path;
  let url = API_PREFIX + path;
  if (query) {
    const sp = new URLSearchParams();
    for (const [k, v] of Object.entries(query)) {
      if (v === null || v === undefined || v === "") continue;
      sp.append(k, String(v));
    }
    const qs = sp.toString();
    if (qs) url += (url.includes("?") ? "&" : "?") + qs;
  }
  return url;
}

let redirecting = false;
function redirectToLogin() {
  if (typeof window === "undefined" || redirecting) return;
  if (window.location.pathname.startsWith("/login")) return;
  if (accessFor(window.location.pathname) === "public") return;
  redirecting = true;
  const next = encodeURIComponent(window.location.pathname + window.location.search);
  // Vollständiges Neuladen beabsichtigt: verwirft allen Client-Zustand der abgelaufenen Sitzung.
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  window.location.assign(`/login?next=${next}`);
}

export async function api<T>(
  path: string,
  init?: { method?: Method; body?: unknown; query?: QueryParams; signal?: AbortSignal },
): Promise<T> {
  const method = init?.method ?? "GET";
  const headers: Record<string, string> = { Accept: "application/json" };
  let body: BodyInit | undefined;
  if (init?.body !== undefined) {
    if (typeof FormData !== "undefined" && init.body instanceof FormData) {
      body = init.body;
    } else {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(init.body);
    }
  }
  if (method !== "GET") {
    const csrf = readCookie(CSRF_COOKIE);
    if (csrf) headers[CSRF_HEADER] = csrf;
  }
  let res: Response;
  try {
    res = await fetch(buildUrl(path, init?.query), {
      method,
      headers,
      body,
      credentials: "same-origin",
      signal: init?.signal,
      cache: "no-store",
    });
  } catch (e) {
    if ((e as Error)?.name === "AbortError") throw e;
    throw new ApiError(0, "netzwerk", "Keine Verbindung zum Server");
  }
  if (res.status === 204) return undefined as T;
  const ct = res.headers.get("content-type") ?? "";
  let payload: unknown = null;
  if (ct.includes("application/json")) {
    payload = await res.json().catch(() => null);
  } else if (!res.ok) {
    payload = await res.text().catch(() => null);
  } else {
    // Nicht-JSON (z. B. CSV-Export) als Text zurückgeben
    return (await res.text()) as T;
  }
  if (!res.ok) {
    const err = (payload as { error?: { code?: string; message?: string; details?: unknown } } | null)?.error;
    const apiErr = new ApiError(
      res.status,
      err?.code ?? (res.status === 401 ? "nicht_angemeldet" : "fehler"),
      err?.message ?? (typeof payload === "string" && payload ? payload.slice(0, 200) : `Fehler ${res.status}`),
      err?.details,
    );
    if (res.status === 401 && !path.startsWith("/v1/auth/")) redirectToLogin();
    throw apiErr;
  }
  return payload as T;
}

function shouldRetry(failureCount: number, error: unknown): boolean {
  if (error instanceof ApiError && error.status >= 400 && error.status < 500) return false;
  return failureCount < 2;
}

export function useApi<T>(
  path: string | null,
  opts?: { query?: QueryParams; refetchInterval?: number; enabled?: boolean },
): UseQueryResult<T, ApiError> {
  return useQuery<T, ApiError>({
    queryKey: [path, opts?.query ?? null],
    queryFn: ({ signal }) => api<T>(path as string, { query: opts?.query, signal }),
    enabled: path !== null && opts?.enabled !== false,
    refetchInterval: opts?.refetchInterval,
    placeholderData: keepPreviousData,
    retry: shouldRetry,
  });
}

/** Prüft, ob ein Query-Key (erstes Element = Pfad) zu einem der Präfixe passt. */
export function keyMatches(key: readonly unknown[], prefixes: string[]): boolean {
  const p = key[0];
  return typeof p === "string" && prefixes.some((pre) => p === pre || p.startsWith(pre.endsWith("/") ? pre : pre + "/") || p.startsWith(pre + "?"));
}

export function useApiMutation<TBody = unknown, TRes = unknown>(
  method: "POST" | "PUT" | "PATCH" | "DELETE",
  path: string | ((body: TBody) => string),
  opts?: { invalidate?: string[] },
): UseMutationResult<TRes, ApiError, TBody> {
  const qc = useQueryClient();
  return useMutation<TRes, ApiError, TBody>({
    mutationFn: (body: TBody) =>
      api<TRes>(typeof path === "function" ? path(body) : path, {
        method,
        body: body === undefined || body === null ? undefined : body,
      }),
    onSuccess: async () => {
      if (opts?.invalidate?.length) {
        await qc.invalidateQueries({ predicate: (q) => keyMatches(q.queryKey, opts.invalidate!) });
      }
    },
  });
}

/** Fehlertext für Anzeige. */
export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error) return error.message;
  return "Unbekannter Fehler";
}
