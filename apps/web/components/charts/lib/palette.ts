/**
 * Diagrammpalette (validiert mit dataviz/scripts/validate_palette.js, siehe docs/bereiche/F-WEB-CHARTS.md).
 *
 * * Kategorial: 6 Slots in fester Reihenfolge, OHNE Grün/Rot (reserviert für Auf/Ab).
 *   Reihenfolge besteht alle Prüfungen (benachbarte Paare) in dunkel (#111111, #090909) und hell (#ffffff).
 * * Streudiagramm/Gruppen (alle Paare): nur 3 Slots (Blau, Orange, Aqua) – mehr Gruppen → „Weitere“.
 * * Neutral (eine Serie): Primärtinte (Text-Token) statt Farbe – passend zum Schwarz-Weiß-Design.
 * * Divergierend Rendite: Rot ↔ Grau ↔ Grün (Pflichtenheft); Korrelation: Orange ↔ Grau ↔ Blau.
 */
export type ChartMode = "dark" | "light";

export const CATEGORICAL: Record<ChartMode, readonly string[]> = {
  // Blau, Orange, Violett, Magenta, Gelb, Aqua
  dark: ["#338ced", "#e76624", "#9887ef", "#e24d8b", "#d28e05", "#00a888"],
  light: ["#257de0", "#f47230", "#6a4ce2", "#ee7fac", "#f2a600", "#00b894"],
};

export const SCATTER_GROUPS: Record<ChartMode, readonly string[]> = {
  dark: ["#338ced", "#e76624", "#00a888"],
  light: ["#257de0", "#f47230", "#00b894"],
};

export const CORRELATION: Record<ChartMode, { neg: string; pos: string }> = {
  dark: { neg: "#e76624", pos: "#338ced" },
  light: { neg: "#f47230", pos: "#257de0" },
};

/** Farbe für Serie i; jenseits der Palette: zurückgenommene Tinte (Legende erklärt „weitere“). */
export function seriesColor(i: number, mode: ChartMode, overflow: string): string {
  const p = CATEGORICAL[mode];
  return i < p.length ? p[i] : overflow;
}
