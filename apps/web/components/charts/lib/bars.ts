/** Balkenpfad: 4-px-Rundung am Datenende, eckig an der Grundlinie. */
export function barPath(
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  end: "right" | "left" | "top" | "bottom",
  radius = 4,
): string {
  const [l, r] = x0 < x1 ? [x0, x1] : [x1, x0];
  const [t, b] = y0 < y1 ? [y0, y1] : [y1, y0];
  const w = r - l;
  const h = b - t;
  if (w <= 0 || h <= 0) return "";
  const rr = Math.max(0, Math.min(radius, (end === "top" || end === "bottom" ? w : h) / 2, end === "top" || end === "bottom" ? h : w));
  switch (end) {
    case "top":
      return `M${l},${b}V${t + rr}Q${l},${t} ${l + rr},${t}H${r - rr}Q${r},${t} ${r},${t + rr}V${b}Z`;
    case "bottom":
      return `M${l},${t}H${r}V${b - rr}Q${r},${b} ${r - rr},${b}H${l + rr}Q${l},${b} ${l},${b - rr}Z`;
    case "right":
      return `M${l},${t}H${r - rr}Q${r},${t} ${r},${t + rr}V${b - rr}Q${r},${b} ${r - rr},${b}H${l}Z`;
    default:
      return `M${r},${t}V${b}H${l + rr}Q${l},${b} ${l},${b - rr}V${t + rr}Q${l},${t} ${l + rr},${t}Z`;
  }
}
