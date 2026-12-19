/**
 * Registry der Übersicht-Module. Jeder Bereich liefert `modules` aus components/<bereich>/dashboard.tsx
 * (Vertrag §6). Reihenfolge hier = Standardreihenfolge.
 */
import { modules as ai } from "@/components/ai/dashboard";
import { modules as alerts } from "@/components/alerts/dashboard";
import { modules as macro } from "@/components/macro/dashboard";
import { modules as markets } from "@/components/markets/dashboard";
import { modules as news } from "@/components/news/dashboard";
import { modules as portfolio } from "@/components/portfolio/dashboard";
import { modules as ranking } from "@/components/ranking/dashboard";
import { modules as strategy } from "@/components/strategy/dashboard";

import type { Access } from "@/lib/access";

import type { DashboardModule } from "./types";

export const AREAS: { area: string; label: string; modules: DashboardModule[] }[] = [
  { area: "markets", label: "Märkte", modules: markets },
  { area: "ranking", label: "Ranking & Ideen", modules: ranking },
  { area: "ai", label: "KI-Analysen", modules: ai },
  { area: "portfolio", label: "Portfolio", modules: portfolio },
  { area: "alerts", label: "Watchlists & Alarme", modules: alerts },
  { area: "news", label: "Nachrichten", modules: news },
  { area: "macro", label: "Wirtschaft & Termine", modules: macro },
  { area: "strategy", label: "Strategien", modules: strategy },
];

export function allModules(): DashboardModule[] {
  const seen = new Set<string>();
  const out: DashboardModule[] = [];
  for (const a of AREAS) {
    for (const m of a.modules ?? []) {
      if (!m || seen.has(m.id)) continue;
      seen.add(m.id);
      out.push(m);
    }
  }
  return out;
}

/** Wer welches Modul sieht (Spiegel der Backend-Rechte, docs/KONTEN.md). Unbekannte Module: nur Eigentümer. */
const OWNER_MODULES = ["ai.", "ranking.", "strategy.", "macro-bericht", "news.trends"];
const USER_MODULES = ["alerts.", "portfolio-"];
const PUBLIC_MODULES = ["markets.", "macro-termine", "macro-regime", "macro-stimmung", "news.important"];

export function moduleAccess(id: string): Access {
  if (OWNER_MODULES.some((p) => id.startsWith(p))) return "owner";
  if (USER_MODULES.some((p) => id.startsWith(p))) return "user";
  if (PUBLIC_MODULES.some((p) => id.startsWith(p))) return "public";
  return "owner";
}
