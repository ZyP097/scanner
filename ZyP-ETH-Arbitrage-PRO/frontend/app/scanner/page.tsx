"use client";
import { useState } from "react";
import { NetBar, Ruler } from "@/components/Ruler";
import { Empty, Note, Panel, Signed } from "@/components/ui";
import { useData } from "@/lib/data";
import { ago, amount, compact, num, pct, STRATEGY, usd } from "@/lib/format";
import type { MarketRow } from "@/lib/types";

const WORD: Record<string, string> = { PROFITABILA: "Peste prag", "SUB PRAG": "Câștig prea mic", "SUB COST": "Sub cost" };
const price = (v: number | null) => (v === null ? "nu se aplică" : num(v, v < 10 ? 5 : 2));

export default function Scanner() {
  const { market, now } = useData(), [filter, setFilter] = useState("toate"), [open, setOpen] = useState<string | null>(null);
  if (!market) return <Empty title="Se citește piața">Comparația apare după prima scanare completă.</Empty>;
  const kinds = [...new Set(market.map((r) => r.strategy))], rows = market.filter((r) => filter === "toate" || r.strategy === filter), scale = Math.max(...rows.map((r) => Math.abs(r.netProfitUsd)), 0.0001);
  const toggle = (id: string) => setOpen(open === id ? null : id);
  return (
    <div className="grid gap-5">
      <div><h1>Piața, comparată acum</h1><div className="mt-1.5"><Note>Fiecare rând este un traseu întreg, calculat cu schimburi reale pe starea rețelei. Rezultatul net este după taxele DEX, comisionul Aave și gas.</Note></div></div>
      <div role="group" aria-label="Filtru după strategie" className="flex flex-wrap gap-2">{["toate", ...kinds].map((k) => <button key={k} type="button" aria-pressed={filter === k} onClick={() => setFilter(k)} className={`min-h-10 rounded-md px-3 text-[14px] ${filter === k ? "bg-cyan font-semibold text-ground" : "bg-panel text-soft hover:text-ink"}`}>{k === "toate" ? "Toate" : STRATEGY[k] ?? k}</button>)}</div>
      {!rows.length ? <Empty title="Niciun traseu cotat">Fondurile nu au răspuns la ultima citire. Tabelul se reface la 5 secunde.</Empty> : (<>
        <ul className="grid gap-3 xl:hidden">{rows.map((r) => <li key={r.routeId}><Panel><button type="button" onClick={() => toggle(r.routeId)} aria-expanded={open === r.routeId} className="w-full text-left"><span className="flex items-baseline justify-between gap-3"><span className="font-semibold">{r.pair}</span><Signed value={r.netProfitUsd} text={usd(r.netProfitUsd, true)} className="font-semibold" /></span><span className="mt-1 block text-[14px] text-soft">{r.dexA}, apoi {r.dexB}</span><span className="mt-3 block"><NetBar value={r.netProfitUsd} scale={scale} /></span></button>{open === r.routeId && <Detail r={r} now={now} />}</Panel></li>)}</ul>
        <div className="hidden overflow-x-auto rounded-lg bg-panel xl:block">
          <table className="w-full text-[14px]"><thead><tr className="text-left text-dim [&>th]:px-3 [&>th]:py-3 [&>th]:font-normal"><th>Pereche</th><th>DEX A</th><th>DEX B</th><th className="text-right">Cumpără la</th><th className="text-right">Vinde la</th><th className="text-right">Diferență</th><th className="text-right">Lichiditate</th><th className="text-right">Volum 24 h</th><th className="text-right">Impact</th><th className="text-right">Gas</th><th className="text-right">Aave</th><th className="text-right">Net</th><th className="w-24"><span className="sr-only">Net față de zero</span></th><th>Stare</th></tr></thead>
            <tbody>{rows.map((r) => <Row key={r.routeId} r={r} scale={scale} open={open === r.routeId} toggle={() => toggle(r.routeId)} now={now} />)}</tbody></table>
        </div>
      </>)}
    </div>
  );
}
function Row({ r, scale, open, toggle, now }: { r: MarketRow; scale: number; open: boolean; toggle: () => void; now: number }) {
  return (<>
    <tr className="border-t border-line [&>td]:px-3 [&>td]:py-2.5"><td><button type="button" onClick={toggle} aria-expanded={open} className="text-left font-medium underline-offset-4 hover:underline">{r.pair}</button></td><td className="text-soft">{r.dexA}</td><td className="text-soft">{r.dexB}</td><td className="num text-right">{price(r.buyPrice)}</td><td className="num text-right">{price(r.sellPrice)}</td><td className="num text-right">{pct(r.differenceBps, true)}</td><td className="num text-right">{compact(r.liquidityUsd)}</td><td className="num text-right">{compact(r.volumeUsd)}</td><td className="num text-right">{pct(r.priceImpactBps)}</td><td className="num text-right">{usd(r.estimatedGasUsd)}</td><td className="num text-right">{usd(r.flashLoanFeeUsd)}</td><td className="text-right"><Signed value={r.netProfitUsd} text={usd(r.netProfitUsd, true)} className="font-semibold" /></td><td><NetBar value={r.netProfitUsd} scale={scale} /></td><td className="whitespace-nowrap text-soft">{WORD[r.status] ?? r.status}</td></tr>
    {open && <tr className="border-t border-line bg-raised/40"><td colSpan={14} className="px-3 py-4"><div className="max-w-[720px]"><Detail r={r} now={now} /></div></td></tr>}
  </>);
}
function Detail({ r, now }: { r: MarketRow; now: number }) {
  const facts: [string, string][] = [["Suma împrumutată", amount(r.amount, r.assetSymbol)], ["Strategia", STRATEGY[r.strategy] ?? r.strategy], ["Preț de cumpărare", price(r.buyPrice)], ["Preț de vânzare", price(r.sellPrice)], ["Diferența, după taxele DEX", pct(r.differenceBps, true)], ["Cel mai mic fond", compact(r.liquidityUsd)], ["Volum în 24 h (DexScreener)", compact(r.volumeUsd)], ["Impact asupra prețului", pct(r.priceImpactBps)], ["Scor de risc", r.riskScore === null ? "se calculează numai pentru oportunități" : `${r.riskScore} din 100`], ["Actualizat", ago(r.updatedAt, now)]];
  return (
    <div className="mt-4 border-t border-line pt-4 xl:mt-0 xl:border-0 xl:pt-0"><p className="text-[14px]">{r.path}</p><div className="mt-4"><Ruler gross={r.grossProfitUsd} loanFee={r.flashLoanFeeUsd} gas={r.estimatedGasUsd ?? 0} net={r.netProfitUsd} /></div>
      <dl className="mt-4 grid gap-x-6 text-[14px] sm:grid-cols-2">{facts.map(([k, v]) => <div key={k} className="flex justify-between gap-4 border-t border-line py-2"><dt className="text-dim">{k}</dt><dd className="text-right">{v}</dd></div>)}</dl></div>
  );
}
