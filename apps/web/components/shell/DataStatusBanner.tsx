"use client";
import { AlertTriangle } from "lucide-react";

import { useDataStatus } from "@/lib/stream";

const bar = "flex items-start gap-2 border-b px-4 py-1.5 text-xs leading-5";

/**
 * Hinweis des Veraltet-Wächters (für alle Besucher): erscheint nur, wenn während der Handelszeit
 * keine aktuellen Kurse ankommen oder die Datenprüfung selbst nicht läuft. Betroffene Werte sind
 * zusätzlich einzeln als „Veraltet“ markiert.
 */
export function DataStatusBanner() {
  const ds = useDataStatus();
  if (!ds || (ds.status !== "gestoert" && ds.status !== "waechter_aus")) return null;
  const affected = ds.affected?.length ? ` Betroffen: ${ds.affected.join(", ")}.` : "";
  return (
    <div className={`${bar} border-warn/40 bg-warn-soft text-fg`} role="status" data-testid="data-status-banner">
      <AlertTriangle className="mt-[3px] size-3.5 shrink-0 text-warn" aria-hidden />
      <p>
        {ds.message}
        {ds.status === "gestoert" ? affected : ""}
      </p>
    </div>
  );
}
