"use client";
/** Diagramm-Galerie (nur Entwicklung). Alle Werte sind synthetisch erzeugt – keine Marktdaten. */
import { useMemo, type ReactNode } from "react";

import { BarChart } from "@/components/charts/BarChart";
import { CorrelationMatrix } from "@/components/charts/CorrelationMatrix";
import { FanChart } from "@/components/charts/FanChart";
import { Gauge } from "@/components/charts/Gauge";
import { Histogram } from "@/components/charts/Histogram";
import { LineChart } from "@/components/charts/LineChart";
import { PriceChart } from "@/components/charts/PriceChart";
import { RadarChart } from "@/components/charts/RadarChart";
import { ScatterPlot } from "@/components/charts/ScatterPlot";
import { Sparkline } from "@/components/charts/Sparkline";
import { StackedBar } from "@/components/charts/StackedBar";
import { Treemap } from "@/components/charts/Treemap";
import { useThemePref } from "@/lib/theme";

import { indicators, normal, ohlcv, rng, walk, weekdays } from "./data";

const SYN = "Beispieldaten – synthetisch";

function Section({ title, note, children, wide }: { title: string; note?: string; children: ReactNode; wide?: boolean }) {
  return (
    <section className={`border-t border-line pt-4 ${wide ? "lg:col-span-2" : ""}`} aria-labelledby={`h-${title}`}>
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 id={`h-${title}`} className="text-sm font-semibold text-fg">
          {title}
        </h2>
        <span className="rounded border border-warn/40 px-1.5 py-0.5 text-[11px] text-warn">{SYN}</span>
      </div>
      {note && <p className="mb-2 text-xs text-muted">{note}</p>}
      {children}
    </section>
  );
}

export function Gallery() {
  const [pref, setPref] = useThemePref();

  const d = useMemo(() => {
    const prices = ohlcv(7);
    const ind = indicators(prices);
    const cmpDays = weekdays("2025-01-02", 260);
    const cmpA = walk(11, 260, 80);
    const cmpB = walk(12, 260, 240, 0.01, 0.0001);
    const r = rng(42);
    const sectors = ["Sektor A", "Sektor B", "Sektor C", "Sektor D"];
    const tree = Array.from({ length: 34 }, (_, i) => ({
      id: `t${i}`,
      label: `W${String(i + 1).padStart(2, "0")}`,
      sublabel: `Wert ${i + 1}`,
      size: Math.round(Math.exp(2 + 1.4 * normal(r)) * 10) / 10,
      value: i === 9 ? null : Math.round(normal(r) * 180) / 100,
      href: "#treemap",
      group: sectors[i % 4],
    }));
    const scatter = Array.from({ length: 26 }, (_, i) => ({
      id: `p${i}`,
      x: Math.round((10 + 30 * r()) * 10) / 10,
      y: Math.round((-10 + 40 * r()) * 10) / 10,
      size: Math.round(Math.exp(1 + 1.2 * normal(r)) * 100) / 100,
      label: `Idee ${i + 1}`,
      group: ["Gruppe A", "Gruppe B", "Gruppe C"][i % 3],
    }));
    const dailyRet = Array.from({ length: 750 }, () => 0.05 + 1.2 * normal(r) + (r() < 0.03 ? -3 * r() : 0));
    const sorted = [...dailyRet].sort((a, b) => a - b);
    const hist = walk(21, 160, 100, 0.011, 0.0004);
    const histDays = weekdays("2025-06-02", 160 + 60);
    const lastV = hist[hist.length - 1];
    const fan = histDays.slice(160).map((time, k) => {
      const h = k + 1;
      const sd = 0.011 * Math.sqrt(h);
      const m = lastV * (1 + 0.0004 * h);
      return { time, p5: m * (1 - 1.645 * sd), p25: m * (1 - 0.674 * sd), p50: m, p75: m * (1 + 0.674 * sd), p95: m * (1 + 1.645 * sd) };
    });
    // Korrelationsmatrix aus synthetischen Renditen
    const names = ["Aktien A", "Aktien B", "Anleihen", "Gold", "Krypto", "Rohstoffe"];
    const common = Array.from({ length: 250 }, () => normal(r));
    const loads = [0.8, 0.7, -0.35, 0.05, 0.45, 0.3];
    const rets = loads.map((l) => common.map((c) => l * c + Math.sqrt(1 - l * l) * normal(r)));
    const corr = (a: number[], b: number[]) => {
      const ma = a.reduce((s, v) => s + v, 0) / a.length;
      const mb = b.reduce((s, v) => s + v, 0) / b.length;
      let num = 0;
      let da = 0;
      let db = 0;
      a.forEach((v, i) => {
        num += (v - ma) * (b[i] - mb);
        da += (v - ma) ** 2;
        db += (b[i] - mb) ** 2;
      });
      return num / Math.sqrt(da * db);
    };
    const matrix = rets.map((a, i) => rets.map((b, j) => (i === j ? 1 : (i === 4 && j === 5) || (i === 5 && j === 4) ? null : corr(a, b))));
    return {
      prices,
      ind,
      cmp: [
        { label: "Vergleich A", data: cmpDays.map((time, i) => ({ time, value: cmpA[i] })) },
        { label: "Vergleich B", data: cmpDays.map((time, i) => ({ time, value: i > 100 && i < 106 ? null : cmpB[i] })) },
      ],
      tree,
      scatter,
      dailyRet,
      var95: sorted[Math.floor(0.05 * sorted.length)],
      var99: sorted[Math.floor(0.01 * sorted.length)],
      hist: histDays.slice(0, 160).map((time, i) => ({ time, value: hist[i] })),
      fan,
      names,
      matrix,
      lines: ["Portfolio", "Vergleichsindex", "Strategie", "Bargeld"].map((label, k) => {
        const w = walk(30 + k, 200, 100, 0.008 + 0.002 * k);
        return { label, data: weekdays("2025-01-02", 200).map((x, i) => ({ x, y: k === 3 ? 100 + i * 0.01 : w[i] })) };
      }),
    };
  }, []);

  const last = d.prices.filter((p) => p.close !== null).at(-1)!;
  const lv = last.close as number;

  return (
    <main className="mx-auto max-w-[1400px] px-4 py-6">
      <header className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-lg font-semibold text-fg">Diagramm-Galerie</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted">
            Entwicklungsansicht aller Diagrammbausteine. <strong className="text-warn">{SYN}. Keine Marktdaten, keine echten Instrumente.</strong> In
            Produktion nicht erreichbar.
          </p>
        </div>
        <div role="group" aria-label="Farbschema" className="inline-flex rounded border border-line p-0.5 text-xs">
          {(
            [
              ["dark", "Dunkel"],
              ["light", "Hell"],
              ["system", "System"],
            ] as const
          ).map(([k, l]) => (
            <button
              key={k}
              type="button"
              aria-pressed={pref === k}
              onClick={() => setPref(k)}
              className={`min-h-7 rounded-sm px-2.5 ${pref === k ? "bg-surface-2 text-fg" : "text-muted hover:text-fg"}`}
            >
              {l}
            </button>
          ))}
        </div>
      </header>

      <div className="grid gap-x-8 gap-y-8 lg:grid-cols-2">
        <Section title="PriceChart – Kerzen, Overlays, RSI/MACD, Levels, Marker" wide note="Bollinger-Band ist ausgeblendet (Legende anklicken). Lücke Ende Juli: fehlende Kurse bleiben leer.">
          <PriceChart
            data={d.prices}
            overlays={d.ind.overlays}
            lowerPanes={d.ind.panes}
            levels={[
              { price: lv * 1.06, label: "Widerstand", tone: "resistance" },
              { price: lv * 0.93, label: "Unterstützung", tone: "support" },
              { price: lv * 0.97, label: "Fib 38,2 %" },
            ]}
            markers={[
              { time: d.prices[60].time, position: "below", text: "Kauf (Bsp.)", tone: "positive" },
              { time: d.prices[190].time, position: "above", text: "Verkauf (Bsp.)", tone: "negative" },
            ]}
            currency="EUR"
            label="Muster AG (synthetisch)"
            exportName="muster-ag-synthetisch"
          />
        </Section>

        <Section title="PriceChart – Vergleich normiert in %" note="Gemeinsamer Start; Lücke in Vergleich B bleibt sichtbar.">
          <PriceChart data={d.prices} comparison={d.cmp} type="line" height={260} label="Muster AG" exportName="vergleich-synthetisch" />
        </Section>

        <Section title="PriceChart – Fläche ohne Volumen / leerer Zustand">
          <div className="space-y-4">
            <PriceChart data={d.prices.slice(-120)} type="area" showVolume={false} height={200} label="Muster AG" typeSwitch={false} />
            <PriceChart data={[]} height={100} />
          </div>
        </Section>

        <Section title="Sparkline">
          <ul className="space-y-2 text-sm">
            {[
              { n: "Aufwärts", v: walk(1, 30, 100, 0.01, 0.004) },
              { n: "Abwärts", v: walk(2, 30, 100, 0.01, -0.004) },
              { n: "Mit Lücke", v: walk(3, 30).map((x, i) => (i > 10 && i < 14 ? null : x)) },
              { n: "Ein Wert (zu wenig)", v: [100] },
            ].map((s) => (
              <li key={s.n} className="flex items-center justify-between gap-4 border-b border-line pb-2">
                <span className="text-muted">{s.n}</span>
                <Sparkline values={s.v} width={120} ariaLabel={`Verlauf ${s.n} (synthetisch)`} />
              </li>
            ))}
          </ul>
        </Section>

        <Section title="Treemap – Heatmap nach Gruppen" wide note="Fläche = Gewicht, Farbe = Veränderung (symmetrisch). W10 ohne Wert (grau, „k. A.“).">
          <Treemap items={d.tree} height={380} sizeLabel="Gewicht" ariaLabel="Heatmap (synthetisch)" />
        </Section>

        <Section title="LineChart – mehrere Serien">
          <LineChart series={d.lines} yFormat="number" height={260} ariaLabel="Wertentwicklung (synthetisch)" />
        </Section>

        <Section title="LineChart – eine Serie, Fläche, Basislinie; Kategorien">
          <div className="space-y-4">
            <LineChart series={[d.lines[0]]} area baseline={100} baselineLabel="Start" height={200} ariaLabel="Portfolio (synthetisch)" />
            <LineChart
              series={[
                { label: "Umsatz", data: ["2021", "2022", "2023", "2024", "2025"].map((x, i) => ({ x, y: [12.1, 13.4, null, 15.9, 17.2][i] })) },
                { label: "Kosten", data: ["2021", "2022", "2023", "2024", "2025"].map((x, i) => ({ x, y: [9.3, 10.1, 10.8, 11.6, 12.0][i] })) },
              ]}
              xType="category"
              yFormat={(v) => `${v.toLocaleString("de-DE", { maximumFractionDigits: 1 })} Mio.`}
              height={200}
              ariaLabel="Umsatz und Kosten (synthetisch)"
            />
          </div>
        </Section>

        <Section title="BarChart – divergierend (horizontal)">
          <BarChart
            horizontal
            diverging
            valueFormat="pctSigned"
            data={["Sektor A", "Sektor B", "Sektor C", "Sektor D", "Sektor E", "Sektor F", "Sektor G"].map((label, i) => ({ label, value: i === 5 ? null : [2.4, 1.1, 0.3, -0.4, -1.8, 0, -2.6][i], href: "#balken" }))}
            ariaLabel="Veränderung nach Sektor (synthetisch)"
          />
        </Section>

        <Section title="BarChart – vertikal">
          <BarChart
            valueFormat="pctSigned"
            diverging
            data={["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"].map((label, i) => ({ label, value: [1.2, -0.8, 2.1, 0.4, -1.5, 3.0, 0.9, -0.3, -2.2, 1.7, null, 1.1][i] }))}
            height={220}
            ariaLabel="Monatsrenditen (synthetisch)"
          />
        </Section>

        <Section title="ScatterPlot – Chancen-Radar" note="x = Risiko, y = Potenzial, Punktgröße = Liquidität; Quadranten am Median.">
          <ScatterPlot
            points={d.scatter}
            xLabel="Risiko (Volatilität %)"
            yLabel="Potenzial (%)"
            xFormat={(v) => `${v.toLocaleString("de-DE", { maximumFractionDigits: 1 })} %`}
            yFormat="pctSigned"
            sizeLabel="Liquidität"
            sizeFormat="compact"
            quadrantLabels={["Chance, geringes Risiko", "Chance, hohes Risiko", "Defensiv", "Meiden"]}
            ariaLabel="Chancen-Radar (synthetisch)"
          />
        </Section>

        <Section title="RadarChart – Faktorprofil" note="Ein fehlender Wert (Stimmung beim Median) bleibt eine Lücke.">
          <RadarChart
            axes={[
              { key: "q", label: "Qualität" },
              { key: "v", label: "Bewertung" },
              { key: "g", label: "Wachstum" },
              { key: "m", label: "Momentum" },
              { key: "r", label: "Risiko" },
              { key: "s", label: "Stimmung" },
            ]}
            series={[
              { label: "Muster AG", values: { q: 78, v: 42, g: 66, m: 71, r: 55, s: 60 } },
              { label: "Gruppen-Median", values: { q: 60, v: 55, g: 50, m: 48, r: 50, s: null } },
            ]}
            ariaLabel="Faktorprofil (synthetisch)"
          />
        </Section>

        <Section title="Gauge">
          <div className="flex flex-wrap items-start justify-around gap-6">
            <Gauge
              value={68}
              label="Stimmungsindex"
              bands={[
                { from: 0, to: 25, label: "Extreme Angst", tone: "negative" },
                { from: 25, to: 45, label: "Angst", tone: "warning" },
                { from: 45, to: 55, label: "Neutral", tone: "neutral" },
                { from: 55, to: 75, label: "Gier", tone: "positive" },
                { from: 75, to: 100, label: "Extreme Gier", tone: "positive" },
              ]}
            />
            <Gauge value={null} label="Ohne Daten" size={160} />
          </div>
        </Section>

        <Section title="FanChart – Prognosekorridor" note="Quantile 5/25/50/75/95 % – synthetisch, keine Prognose.">
          <FanChart history={d.hist} bands={d.fan} yFormat="price" ariaLabel="Prognosekorridor (synthetisch)" />
        </Section>

        <Section title="Histogram – Renditeverteilung mit VaR">
          <Histogram
            values={d.dailyRet}
            bins={40}
            xFormat="pctSigned"
            markers={[
              { x: d.var95, label: "VaR 95 %" },
              { x: d.var99, label: "VaR 99 %" },
            ]}
            ariaLabel="Verteilung der Tagesrenditen (synthetisch)"
          />
        </Section>

        <Section title="CorrelationMatrix" note="Krypto × Rohstoffe fehlt absichtlich (–).">
          <CorrelationMatrix labels={d.names} matrix={d.matrix} ariaLabel="Korrelationen (synthetisch)" />
        </Section>

        <Section title="StackedBar – Allokation" note="Mehr als 6 Teile werden zu „Sonstige“ zusammengefasst.">
          <StackedBar
            valueFormat={(v) => `${v.toLocaleString("de-DE")} €`}
            items={[
              { label: "Aktien Europa", value: 42000 },
              { label: "Aktien USA", value: 31000 },
              { label: "Anleihen", value: 18000 },
              { label: "Gold", value: 7000 },
              { label: "Bargeld", value: 5000 },
              { label: "Krypto", value: 2500 },
              { label: "Rohstoffe", value: 1500 },
              { label: "Sonstiges", value: 800 },
            ]}
            ariaLabel="Allokation (synthetisch)"
          />
        </Section>
      </div>
    </main>
  );
}
