/** Farbhilfen (rein, ohne DOM) – Hex, Mischung, Kontrast, OKLab-Interpolation. */

export type RGB = [number, number, number];

export function parseColor(input: string): RGB | null {
  const s = input.trim().toLowerCase();
  let m = /^#([0-9a-f]{3})$/.exec(s);
  if (m) {
    const [r, g, b] = m[1].split("").map((c) => parseInt(c + c, 16));
    return [r, g, b];
  }
  m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/.exec(s);
  if (m) {
    const n = parseInt(m[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  m = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/.exec(s);
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3])].map((v) => Math.round(Math.min(255, Math.max(0, v)))) as RGB;
  return null;
}

export function toHex([r, g, b]: RGB): string {
  return "#" + [r, g, b].map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, "0")).join("");
}

/** Lineare Mischung in sRGB: t=0 → a, t=1 → b. */
export function mix(a: string, b: string, t: number): string {
  const ca = parseColor(a);
  const cb = parseColor(b);
  if (!ca || !cb) return a;
  return toHex([0, 1, 2].map((i) => ca[i] + (cb[i] - ca[i]) * t) as RGB);
}

export function withAlpha(color: string, alpha: number): string {
  const c = parseColor(color);
  if (!c) return color;
  return `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${Math.min(1, Math.max(0, alpha))})`;
}

function channel(v: number): number {
  const c = v / 255;
  return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

export function relLuminance(color: string): number {
  const c = parseColor(color);
  if (!c) return 0;
  return 0.2126 * channel(c[0]) + 0.7152 * channel(c[1]) + 0.0722 * channel(c[2]);
}

export function contrast(a: string, b: string): number {
  const la = relLuminance(a);
  const lb = relLuminance(b);
  const [hi, lo] = la > lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

/** Beschriftung in einer Fläche: Weiß oder fast Schwarz – je nach höherem Kontrast. */
export function textOn(fill: string): string {
  return contrast(fill, "#ffffff") >= contrast(fill, "#0b0b0b") ? "#ffffff" : "#0b0b0b";
}

// ---------------------------------------------------------------- OKLab
function srgbToLinear(v: number): number {
  const c = v / 255;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}
function linearToSrgb(v: number): number {
  const c = v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
  return Math.round(Math.min(1, Math.max(0, c)) * 255);
}

export function toOklab(color: string): [number, number, number] | null {
  const c = parseColor(color);
  if (!c) return null;
  const [r, g, b] = c.map(srgbToLinear);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

export function fromOklab([L, A, B]: [number, number, number]): string {
  const l = Math.pow(L + 0.3963377774 * A + 0.2158037573 * B, 3);
  const m = Math.pow(L - 0.1055613458 * A - 0.0638541728 * B, 3);
  const s = Math.pow(L - 0.0894841775 * A - 1.291485548 * B, 3);
  return toHex([
    linearToSrgb(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    linearToSrgb(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    linearToSrgb(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ]);
}

/** Wahrnehmungsgleichmäßige Mischung in OKLab. */
export function mixOklab(a: string, b: string, t: number): string {
  const la = toOklab(a);
  const lb = toOklab(b);
  if (!la || !lb) return mix(a, b, t);
  return fromOklab([0, 1, 2].map((i) => la[i] + (lb[i] - la[i]) * t) as [number, number, number]);
}

/**
 * Divergierende Farbe: v ∈ [-bound, +bound] → neg … mid … pos (OKLab).
 * Werte außerhalb werden gekappt; null/NaN → null (Aufrufer zeigt Lücke).
 */
export function divergingColor(
  v: number | null | undefined,
  bound: number,
  neg: string,
  mid: string,
  pos: string,
): string | null {
  if (v === null || v === undefined || !Number.isFinite(v)) return null;
  const b = bound > 0 ? bound : 1;
  const t = Math.max(-1, Math.min(1, v / b));
  // Wurzelkurve: kleine Ausschläge bleiben sichtbar, ohne große zu übersteuern
  const k = Math.sign(t) * Math.pow(Math.abs(t), 0.75);
  return k >= 0 ? mixOklab(mid, pos, k) : mixOklab(mid, neg, -k);
}
