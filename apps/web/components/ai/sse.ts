"use client";
/**
 * POST mit Server-Sent-Events-Antwort (Assistent). EventSource kann kein POST/CSRF,
 * daher fetch + ReadableStream und ein kleiner SSE-Parser.
 */
import { ApiError, buildUrl, CSRF_COOKIE, CSRF_HEADER, readCookie } from "@/lib/api";

export type SseEvent = { event: string; data: unknown };

/** Zerlegt einen SSE-Puffer in vollständige Ereignisse; gibt den unvollständigen Rest zurück. */
export function parseSse(buffer: string): { events: SseEvent[]; rest: string } {
  const events: SseEvent[] = [];
  const normalized = buffer.replace(/\r\n/g, "\n");
  const blocks = normalized.split("\n\n");
  const rest = blocks.pop() ?? "";
  for (const block of blocks) {
    let event = "message";
    const data: string[] = [];
    for (const line of block.split("\n")) {
      if (!line || line.startsWith(":")) continue;
      const idx = line.indexOf(":");
      const field = idx === -1 ? line : line.slice(0, idx);
      const value = idx === -1 ? "" : line.slice(idx + 1).replace(/^ /, "");
      if (field === "event") event = value;
      else if (field === "data") data.push(value);
    }
    if (!data.length) continue;
    const raw = data.join("\n");
    let parsed: unknown = raw;
    try {
      parsed = JSON.parse(raw);
    } catch {
      /* Klartext-Daten */
    }
    events.push({ event, data: parsed });
  }
  return { events, rest };
}

export async function postSse(
  path: string,
  body: unknown,
  onEvent: (ev: SseEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  const headers: Record<string, string> = { "Content-Type": "application/json", Accept: "text/event-stream" };
  const csrf = readCookie(CSRF_COOKIE);
  if (csrf) headers[CSRF_HEADER] = csrf;
  let res: Response;
  try {
    res = await fetch(buildUrl(path), { method: "POST", headers, body: JSON.stringify(body), credentials: "same-origin", signal });
  } catch (e) {
    if ((e as Error)?.name === "AbortError") throw e;
    throw new ApiError(0, "netzwerk", "Keine Verbindung zum Server");
  }
  if (!res.ok) {
    const payload = (await res.json().catch(() => null)) as { error?: { code?: string; message?: string } } | null;
    throw new ApiError(res.status, payload?.error?.code ?? "fehler", payload?.error?.message ?? `Fehler ${res.status}`);
  }
  if (!res.body) throw new ApiError(0, "stream", "Antwort ohne Datenstrom");
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const { events, rest } = parseSse(buffer);
    buffer = rest;
    for (const ev of events) onEvent(ev);
  }
  const tail = parseSse(buffer + "\n\n");
  for (const ev of tail.events) onEvent(ev);
}
