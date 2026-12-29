"use client";
import { type AutoscaleInfo, BaselineSeries, createChart, HistogramSeries, type IChartApi, LineSeries, LineStyle, type UTCTimestamp } from "lightweight-charts";
import { useEffect, useMemo, useRef, useState } from "react";
import { stamp } from "@/lib/format";
import { Empty } from "./ui";

export interface Point { at: number; value: number }
interface Props { title: string; note?: string; points: Point[]; kind: "zero" | "line" | "bars"; format: (v: number) => string; empty: string; height?: number; step?: number }
const C = { surface: "#101827", grid: "#1b263a", text: "#a9b5c9", line: "#00c2a8", gain: "#22c55e", loss: "#ef4444" };

/** Un grafic TradingView cu o singura serie, valoarea de sub deget si aceleasi date in tabel. */
export function Chart({ title, note, points, kind, format, empty, height = 220, step = 0.01 }: Props) {
  const box = useRef<HTMLDivElement>(null), chart = useRef<IChartApi | null>(null), [table, setTable] = useState(false), [hover, setHover] = useState<Point | null>(null);
  const data = useMemo(() => { const m = new Map<number, number>(); for (const p of points) m.set(Math.floor(p.at / 1000), p.value); return [...m].sort((a, b) => a[0] - b[0]).map(([time, value]) => ({ time: time as UTCTimestamp, value })); }, [points]);
  const last = data.at(-1), shown = hover ?? (last ? { at: last.time * 1000, value: last.value } : null);
  useEffect(() => {
    if (!box.current || table || data.length < 2) return;
    const c = createChart(box.current, {
      autoSize: true, layout: { background: { color: C.surface }, textColor: C.text, fontFamily: "Inter Variable, sans-serif", fontSize: 12 }, grid: { vertLines: { visible: false }, horzLines: { color: C.grid } },
      rightPriceScale: { borderVisible: false }, timeScale: { borderVisible: false, timeVisible: true, secondsVisible: false }, localization: { priceFormatter: format, timeFormatter: (t: UTCTimestamp) => stamp(t * 1000) }, crosshair: { horzLine: { labelBackgroundColor: "#243047" }, vertLine: { labelBackgroundColor: "#243047" } }, handleScroll: { vertTouchDrag: false },
    });
    chart.current = c;
    const s = kind === "zero" ? c.addSeries(BaselineSeries, { baseValue: { type: "price", price: 0 }, topLineColor: C.gain, topFillColor1: "rgba(34,197,94,.16)", topFillColor2: "rgba(34,197,94,.04)", bottomLineColor: C.loss, bottomFillColor1: "rgba(239,68,68,.04)", bottomFillColor2: "rgba(239,68,68,.16)", lineWidth: 2, priceLineVisible: false, lastValueVisible: false })
      : kind === "bars" ? c.addSeries(HistogramSeries, { priceLineVisible: false, lastValueVisible: false, base: 0 }) : c.addSeries(LineSeries, { color: C.line, lineWidth: 2, priceLineVisible: false, lastValueVisible: false });
    s.applyOptions({ priceFormat: { type: "custom", formatter: format, minMove: step } }); // cat de fine sunt valorile de pe axa
    if (kind !== "line") s.applyOptions({ autoscaleInfoProvider: (original: () => AutoscaleInfo | null) => { const r = original(); if (r?.priceRange) r.priceRange = { minValue: Math.min(0, r.priceRange.minValue), maxValue: Math.max(0, r.priceRange.maxValue) }; return r; } }); // pragul de zero se vede mereu
    s.setData(kind === "bars" ? data.map((d) => ({ ...d, color: d.value >= 0 ? C.gain : C.loss })) : data);
    if (kind === "zero") s.createPriceLine({ price: 0, color: "#ffffff", lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: "prag 0" });
    c.timeScale().fitContent();
    c.subscribeCrosshairMove((m) => { const v = m.seriesData.get(s) as { value?: number } | undefined; setHover(m.time && v?.value !== undefined ? { at: (m.time as number) * 1000, value: v.value } : null); });
    return () => { c.remove(); chart.current = null; };
  }, [data, kind, format, step, table]);
  return (
    <figure className="rounded-lg bg-panel p-4 sm:p-5">
      <figcaption className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
        <div><h2>{title}</h2>{note && <p className="mt-0.5 max-w-[60ch] text-[13px] text-dim">{note}</p>}</div>
        {data.length > 1 && <button type="button" onClick={() => setTable(!table)} aria-pressed={table} className="min-h-9 text-[13px] text-cyan underline-offset-4 hover:underline">{table ? "Arată graficul" : "Arată ca tabel"}</button>}
      </figcaption>
      {data.length < 2 ? <div className="mt-4"><Empty title="Încă nu sunt destule date">{empty}</Empty></div> : table ? (
        <div className="mt-3 max-h-64 overflow-auto"><table className="w-full text-[14px]"><thead className="sticky top-0 bg-panel text-left text-dim"><tr><th className="py-1.5 font-normal">Ora</th><th className="py-1.5 text-right font-normal">Valoarea</th></tr></thead><tbody>{[...data].reverse().slice(0, 300).map((d) => <tr key={d.time} className="border-t border-line"><td className="py-1.5">{stamp(d.time * 1000)}</td><td className="num py-1.5 text-right">{format(d.value)}</td></tr>)}</tbody></table></div>
      ) : (<><p className="mt-2 text-[14px] text-soft" aria-live="off">{shown && <><span className="num font-semibold text-ink">{format(shown.value)}</span> la {stamp(shown.at)}</>}</p><div ref={box} style={{ height }} className="mt-2" /></>)}
    </figure>
  );
}
