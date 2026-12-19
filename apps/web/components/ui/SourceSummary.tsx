"use client";
import { Lock } from "lucide-react";

import { providerAttribution, providerName } from "@/lib/providers";
import type { Freshness } from "@/lib/types/core";

const STATUS_TEXT: Record<string, string> = {
  live: "live",
  verzoegert: "verzögert",
  schluss: "Schlusskurs",
  veraltet: "veraltet",
  demo: "Demo",
};

type Group = { key: string; name: string; count: number; statuses: Map<string, number>; locked: boolean };

/**
 * „Datenquellen dieser Liste“: zählt die Zeilen je Anbieter und Status, damit sichtbar ist,
 * woher die Werte stammen – und welche Werte fehlen oder nur mit Lizenz angezeigt werden dürfen.
 */
export function SourceSummary({ items, className }: { items: (Freshness | null | undefined)[]; className?: string }) {
  if (!items.length) return null;
  const groups = new Map<string, Group>();
  let none = 0;
  for (const f of items) {
    if (!f || f.status === "keine_quelle" || !f.provider) {
      none += 1;
      continue;
    }
    const locked = f.status === "nicht_lizenziert";
    const key = `${f.provider}|${locked ? "lock" : "ok"}`;
    const g = groups.get(key) ?? { key, name: providerName(f.provider) ?? f.provider, count: 0, statuses: new Map(), locked };
    g.count += 1;
    if (!locked) g.statuses.set(f.status, (g.statuses.get(f.status) ?? 0) + 1);
    groups.set(key, g);
  }
  const list = [...groups.values()].sort((a, b) => b.count - a.count);
  const attributions = list
    .filter((g) => !g.locked)
    .map((g) => providerAttribution(g.key.split("|")[0]))
    .filter((a): a is { text: string; href: string } => a !== null);
  return (
    <div className={className}>
      <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-xs text-muted">
        <span className="font-medium text-fg">Datenquellen dieser Liste:</span>
        {list.map((g) => (
          <span key={g.key} className="inline-flex items-center gap-1">
            {g.locked ? <Lock className="size-3 text-faint" aria-hidden /> : null}
            <span className="text-fg">{g.name}</span>
            <span className="text-faint">
              {g.count} {g.count === 1 ? "Wert" : "Werte"}
              {g.locked
                ? " · öffentliche Anzeige nicht lizenziert"
                : g.statuses.size
                  ? ` · ${[...g.statuses.entries()].map(([s, n]) => (g.statuses.size > 1 ? `${n} ${STATUS_TEXT[s] ?? s}` : STATUS_TEXT[s] ?? s)).join(", ")}`
                  : ""}
            </span>
          </span>
        ))}
        {attributions.map((a) => (
          <a key={a.href} href={a.href} target="_blank" rel="noopener noreferrer" className="text-fg underline underline-offset-2">
            {a.text}
          </a>
        ))}
        {none ? (
          <span className="text-faint">
            ohne Quelle: {none} {none === 1 ? "Wert" : "Werte"} (es wird nichts geschätzt)
          </span>
        ) : null}
      </p>
    </div>
  );
}
