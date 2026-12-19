/** Treemap-Layout (rein): Squarify, optional nach Gruppen (z. B. Sektoren). */
import { hierarchy, treemap, treemapSquarify } from "d3-hierarchy";

export interface TreemapInput {
  id: string | number;
  label: string;
  sublabel?: string;
  size: number | null;
  value: number | null;
  href?: string;
  group?: string;
}

export interface TreemapCell extends TreemapInput {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  share: number;
}
export interface TreemapGroupBox {
  name: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  size: number;
}

type Node = { name: string; children?: Node[]; item?: TreemapInput };

export function layoutTreemap(items: TreemapInput[], width: number, height: number, gap = 2, groupHeader = 16) {
  const valid = items.filter((i) => typeof i.size === "number" && Number.isFinite(i.size) && (i.size as number) > 0);
  const grouped = valid.some((i) => i.group);
  const root: Node = grouped
    ? {
        name: "root",
        children: [...new Set(valid.map((i) => i.group ?? "Sonstige"))].map((g) => ({
          name: g,
          children: valid.filter((i) => (i.group ?? "Sonstige") === g).map((i) => ({ name: String(i.id), item: i })),
        })),
      }
    : { name: "root", children: valid.map((i) => ({ name: String(i.id), item: i })) };
  const h = hierarchy<Node>(root)
    .sum((d) => (d.item ? (d.item.size as number) : 0))
    .sort((a, b) => (b.value ?? 0) - (a.value ?? 0));
  const total = h.value ?? 1;
  const tm = treemap<Node>()
    .tile(treemapSquarify.ratio(1.3))
    .size([width, height])
    .paddingInner(gap)
    .paddingTop((n) => (grouped && n.depth === 1 && height > 160 ? groupHeader : 0))
    .round(true);
  const laid = tm(h);
  const cells: TreemapCell[] = laid.leaves().filter((l) => l.data.item).map((l) => ({
    ...(l.data.item as TreemapInput),
    x0: l.x0,
    y0: l.y0,
    x1: l.x1,
    y1: l.y1,
    share: (l.value ?? 0) / total,
  }));
  const groups: TreemapGroupBox[] = grouped
    ? (laid.children ?? []).map((g) => ({ name: g.data.name, x0: g.x0, y0: g.y0, x1: g.x1, y1: g.y1, size: g.value ?? 0 }))
    : [];
  return { cells, groups, excluded: items.length - valid.length };
}

/** Beschriftung nur, wenn sie mit Abstand passt (nie abschneiden). */
export function labelFit(w: number, h: number, labelW: number, valueW: number): "both" | "label" | "none" {
  if (w >= labelW + 8 && w >= valueW + 8 && h >= 34) return "both";
  if (w >= labelW + 8 && h >= 18) return "label";
  return "none";
}
