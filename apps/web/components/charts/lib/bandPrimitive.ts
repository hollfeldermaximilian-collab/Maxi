/**
 * Füllung zwischen oberer und unterer Bandgrenze (z. B. Bollinger, Keltner) als
 * Serien-Primitive für lightweight-charts 5. Lücken (null) unterbrechen die Fläche.
 */
import type {
  IChartApi,
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesApi,
  ISeriesPrimitive,
  SeriesAttachedParameter,
  SeriesType,
  Time,
} from "lightweight-charts";

export interface BandPoint {
  t: number;
  upper: number | null;
  lower: number | null;
}

type Target = Parameters<IPrimitivePaneRenderer["draw"]>[0];
type Seg = { x: number; u: number; l: number }[];

class BandRenderer implements IPrimitivePaneRenderer {
  constructor(
    private segs: Seg[],
    private color: string,
  ) {}
  draw() {}
  drawBackground(target: Target) {
    target.useBitmapCoordinateSpace(({ context: ctx, horizontalPixelRatio: hr, verticalPixelRatio: vr }) => {
      ctx.fillStyle = this.color;
      for (const seg of this.segs) {
        if (seg.length < 2) continue;
        ctx.beginPath();
        ctx.moveTo(seg[0].x * hr, seg[0].u * vr);
        for (let i = 1; i < seg.length; i++) ctx.lineTo(seg[i].x * hr, seg[i].u * vr);
        for (let i = seg.length - 1; i >= 0; i--) ctx.lineTo(seg[i].x * hr, seg[i].l * vr);
        ctx.closePath();
        ctx.fill();
      }
    });
  }
}

class BandView implements IPrimitivePaneView {
  segs: Seg[] = [];
  constructor(private color: string) {}
  zOrder() {
    return "bottom" as const;
  }
  renderer() {
    return new BandRenderer(this.segs, this.color);
  }
}

export class BandFill implements ISeriesPrimitive<Time> {
  private chart: IChartApi | null = null;
  private series: ISeriesApi<SeriesType> | null = null;
  private view: BandView;
  constructor(
    private points: BandPoint[],
    color: string,
  ) {
    this.view = new BandView(color);
  }
  attached(p: SeriesAttachedParameter<Time>) {
    this.chart = p.chart as IChartApi;
    this.series = p.series as ISeriesApi<SeriesType>;
  }
  detached() {
    this.chart = null;
    this.series = null;
  }
  updateAllViews() {
    const chart = this.chart;
    const series = this.series;
    if (!chart || !series) return;
    // ausgeblendete Serie → keine Fläche
    if (!series.options().visible) {
      this.view.segs = [];
      return;
    }
    const ts = chart.timeScale();
    const segs: Seg[] = [];
    let cur: Seg = [];
    for (const p of this.points) {
      const x = p.upper === null || p.lower === null ? null : ts.timeToCoordinate(p.t as Time);
      const u = p.upper === null ? null : series.priceToCoordinate(p.upper);
      const l = p.lower === null ? null : series.priceToCoordinate(p.lower);
      if (x === null || u === null || l === null) {
        if (cur.length) segs.push(cur);
        cur = [];
        continue;
      }
      cur.push({ x, u, l });
    }
    if (cur.length) segs.push(cur);
    this.view.segs = segs;
  }
  paneViews() {
    return [this.view];
  }
}
