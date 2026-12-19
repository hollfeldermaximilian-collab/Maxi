import type { ComponentType } from "react";

/** Übersicht-Modul (Vertrag §6). Jeder Bereich exportiert `modules` aus components/<bereich>/dashboard.tsx. */
export type DashboardModule = {
  id: string;
  title: string;
  description: string;
  size: "s" | "m" | "l" | "xl";
  defaultEnabled: boolean;
  Component: ComponentType;
};

export type DashboardPrefs = {
  order: string[];
  hidden: string[];
  sizes: Record<string, DashboardModule["size"]>;
};
