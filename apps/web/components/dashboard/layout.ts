/** Reine Logik der Übersicht-Anordnung (testbar). */
import type { DashboardModule, DashboardPrefs } from "./types";

export type LayoutPrefs = DashboardPrefs & { shown?: string[] };

export const EMPTY_PREFS: LayoutPrefs = { order: [], hidden: [], sizes: {}, shown: [] };

export function sanitizePrefs(raw: unknown): LayoutPrefs {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<LayoutPrefs>;
  const arr = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
  const sizes: LayoutPrefs["sizes"] = {};
  if (r.sizes && typeof r.sizes === "object") {
    for (const [k, v] of Object.entries(r.sizes)) if (v === "s" || v === "m" || v === "l" || v === "xl") sizes[k] = v;
  }
  return { order: arr(r.order), hidden: arr(r.hidden), shown: arr(r.shown), sizes };
}

/** Module in gespeicherter Reihenfolge; neue Module hinten in Standardreihenfolge. */
export function orderedModules(all: DashboardModule[], prefs: LayoutPrefs): DashboardModule[] {
  const byId = new Map(all.map((m) => [m.id, m]));
  const out: DashboardModule[] = [];
  for (const id of prefs.order) {
    const m = byId.get(id);
    if (m) {
      out.push(m);
      byId.delete(id);
    }
  }
  for (const m of all) if (byId.has(m.id)) out.push(m);
  return out;
}

export function isVisible(m: DashboardModule, prefs: LayoutPrefs): boolean {
  if (prefs.hidden.includes(m.id)) return false;
  if (m.defaultEnabled) return true;
  return (prefs.shown ?? []).includes(m.id);
}

export function sizeOf(m: DashboardModule, prefs: LayoutPrefs): DashboardModule["size"] {
  return prefs.sizes[m.id] ?? m.size;
}

export function move(prefs: LayoutPrefs, all: DashboardModule[], id: string, delta: number): LayoutPrefs {
  const ids = orderedModules(all, prefs).map((m) => m.id);
  const i = ids.indexOf(id);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= ids.length) return prefs;
  [ids[i], ids[j]] = [ids[j], ids[i]];
  return { ...prefs, order: ids };
}

export function moveTo(prefs: LayoutPrefs, all: DashboardModule[], id: string, targetId: string): LayoutPrefs {
  if (id === targetId) return prefs;
  const ids = orderedModules(all, prefs).map((m) => m.id);
  const from = ids.indexOf(id);
  const to = ids.indexOf(targetId);
  if (from < 0 || to < 0) return prefs;
  ids.splice(from, 1);
  ids.splice(to, 0, id);
  return { ...prefs, order: ids };
}

export function setVisible(prefs: LayoutPrefs, id: string, visible: boolean): LayoutPrefs {
  const hidden = prefs.hidden.filter((x) => x !== id);
  const shown = (prefs.shown ?? []).filter((x) => x !== id);
  return visible ? { ...prefs, hidden, shown: [...shown, id] } : { ...prefs, hidden: [...hidden, id], shown };
}

export function setSize(prefs: LayoutPrefs, id: string, size: DashboardModule["size"]): LayoutPrefs {
  return { ...prefs, sizes: { ...prefs.sizes, [id]: size } };
}

export const SIZE_CLASS: Record<DashboardModule["size"], string> = {
  s: "md:col-span-3 xl:col-span-3",
  m: "md:col-span-3 xl:col-span-4",
  l: "md:col-span-6 xl:col-span-6",
  xl: "md:col-span-6 xl:col-span-12",
};

export const SIZE_LABEL: Record<DashboardModule["size"], string> = { s: "Klein", m: "Mittel", l: "Groß", xl: "Volle Breite" };
