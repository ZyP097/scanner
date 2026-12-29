"use client";
import { useState } from "react";
import { NetBar, Ruler } from "@/components/Ruler";
import { Empty, Note, Panel, Signed } from "@/components/ui";
import { useData } from "@/lib/data";
import { ago, amount, compact, num, pct, quote, STRATEGY, usd } from "@/lib/format";
import type { MarketRow } from "@/lib/types";

const WORD: Record<string, string> = { PROFITABILA: "Peste prag", "SUB PRAG": "Câștig prea mic", "SUB COST": "Sub cost" };
const price = (v: number | null) => (v === null ? "nu se aplică" : quote(v)), risk = (v: number | null) => (v === null ? "neevaluat" : `risc ${v} din 100`);

export default function Scanner() {
  const { market, now, overview, source } = useData(), [filter, setFilter] = useState("toate"), [open, setOpen] = useState<string | null>(null);
  if (!market) return <Empty title="Se citește piața">Comparația apare după prima scanare completă.</Empty>;
  const kinds = [...new Set(market.map((r) => r.strategy))], rows = market.filter((r) => filter === "toate" || r.strategy === filter), scale = Math.max(...rows.map((r) => Math.abs(r.netBps)), 0.01);
  const toggle = (id: string) => setOpen(open === id ? null : id);
  return (
    <div className="grid gap-5">
      <div><h1>{source === "snapshot" ? "Piața, la ultima rulare" : "Piața, comparată acum"}</h1><div className="mt-1.5"><Note>Fiecare rând este un traseu întreg, calculat cu schimburi reale pe starea rețelei. Rezultatul net este după taxele DEX, comisionul Aave și gas. {overview && `Motorul compară ${num(overview.scanner.routes)} trasee la fiecare schimbare de preț; aici sunt cele mai aproape de câștig.`}</Note></div></div>
      <div role="group" aria-label="Filtru după strategie" className="flex flex-wrap gap-2">{["toate", ...kinds].map((k) => <button key={k} type="button" aria-pressed={filter === k} onClick={() => setFilter(k)} className={`min-h-11 rounded-md px-3.5 text-[14px] ${filter === k ? "bg-cyan font-semibold text-ground" : "bg-panel text-soft hover:text-ink"}`}>{k === "toate" ? "Toate" : STRATEGY[k] ?? k}</button>)}</div>
      {!rows.length ? <Empty title="Niciun traseu cotat">Fondurile nu au răspuns la ultima citire. Tabelul se reface la 5 secunde.</Empty> : (<>
        <ul className="grid gap-3 md:hidden">{rows.map((r) => <li key={r.routeId}><Panel><button type="button" onClick={() => toggle(r.routeId)} aria-expanded={open === r.routeId} className="w-full text-left"><span className="flex items-baseline justify-between gap-3"><span className="font-semibold">{r.pair}</span><Signed value={r.netProfitUsd} text={usd(r.netProfitUsd, true)} className="font-semibold" /></span><span className="mt-1 flex items-baseline justify-between gap-3 text-[14px] text-soft"><span>{r.dexes.join(" → ")}</span><span className="num">{pct(r.netBps, true)}</span></span><span className="mt-3 block"><NetBar value={r.netBps} scale={scale} /></span></button>{open === r.routeId && <div className="mt-4 border-t border-line pt-4"><Detail r={r} now={now} /></div>}</Panel></li>)}</ul>
        <div className="hidden overflow-x-auto rounded-lg bg-panel md:block">
          <table className="w-full text-[14px]">
            <caption className="sr-only">Trasee de arbitraj comparate, cu costuri și rezultat net</caption>
            <thead><tr className="align-bottom text-left text-[13px] leading-snug text-dim [&>th]:px-3 [&>th]:py-3 [&>th]:font-normal">
              <Head a="Pereche" b="DEX A → DEX B" /><Head right a="Cumpără la" b="Vinde la" /><Head right a="Diferență" b="Impact" /><Head right a="Lichiditate" b="Volum 24 h" /><Head right a="Comision Aave" b="Gas" /><Head right a="Net estimat" b="din sumă" /><th className="hidden w-28 lg:table-cell"><span className="sr-only">Net față de zero</span></th><Head a="Stare" b="Risc" />
            </tr></thead>
            <tbody>{rows.map((r) => <Row key={r.routeId} r={r} scale={scale} open={open === r.routeId} toggle={() => toggle(r.routeId)} now={now} />)}</tbody>
          </table>
        </div>
      </>)}
    </div>
  );
}
const Head = ({ a, b, right }: { a: string; b: string; right?: boolean }) => <th scope="col" className={right ? "text-right" : ""}><span className="block whitespace-nowrap text-soft">{a}</span><span className="block whitespace-nowrap">{b}</span></th>;
const Two = ({ a, b }: { a: string; b: string }) => <td className="text-right"><span className="num block">{a}</span><span className="num block text-dim">{b}</span></td>;

function Row({ r, scale, open, toggle, now }: { r: MarketRow; scale: number; open: boolean; toggle: () => void; now: number }) {
  const two = r.dexes.length === 2;
  return (<>
    <tr onClick={toggle} className="cursor-pointer border-t border-line align-top hover:bg-raised/40 [&>td]:px-3 [&>td]:py-3">
      <td><button type="button" onClick={(e) => { e.stopPropagation(); toggle(); }} aria-expanded={open} className="block text-left font-medium underline-offset-4 hover:underline">{r.pair}</button><span className="block text-dim">{r.dexes.join(" → ")}</span></td>
      {two ? <Two a={price(r.buyPrice)} b={price(r.sellPrice)} /> : <td className="whitespace-nowrap text-right text-dim">{r.dexes.length} schimburi</td>}
      <Two a={pct(r.differenceBps, true)} b={pct(r.priceImpactBps)} /><Two a={compact(r.liquidityUsd)} b={compact(r.volumeUsd)} /><Two a={usd(r.flashLoanFeeUsd)} b={usd(r.estimatedGasUsd)} />
      <td className="text-right"><Signed value={r.netProfitUsd} text={usd(r.netProfitUsd, true)} className="block font-semibold" /><span className="num block text-dim">{pct(r.netBps, true)}</span></td>
      <td className="hidden lg:table-cell"><div className="pt-1.5"><NetBar value={r.netBps} scale={scale} /></div></td>
      <td><span className="block whitespace-nowrap">{WORD[r.status] ?? r.status}</span><span className="block whitespace-nowrap text-dim">{risk(r.riskScore)}</span></td>
    </tr>
    {open && <tr className="border-t border-line bg-raised/40"><td colSpan={8} className="px-3 py-4"><div className="max-w-[720px]"><Detail r={r} now={now} /></div></td></tr>}
  </>);
}
function Detail({ r, now }: { r: MarketRow; now: number }) {
  const facts: [string, string][] = [["Suma împrumutată", amount(r.amount, r.assetSymbol)], ["Strategia", STRATEGY[r.strategy] ?? r.strategy], ["Preț de cumpărare", price(r.buyPrice)], ["Preț de vânzare", price(r.sellPrice)], ["Diferența, după taxele DEX", pct(r.differenceBps, true)], ["Impact asupra prețului", pct(r.priceImpactBps)], ["Cel mai mic fond", compact(r.liquidityUsd)], ["Volum în 24 h (DexScreener)", compact(r.volumeUsd)], ["Scor de risc", r.riskScore === null ? "numai pentru oportunități" : `${r.riskScore} din 100`], ["Actualizat", ago(r.updatedAt, now)]];
  return (
    <div><p className="text-[14px]">{r.path}</p><div className="mt-4"><Ruler gross={r.grossProfitUsd} loanFee={r.flashLoanFeeUsd} gas={r.estimatedGasUsd ?? 0} bid={r.priorityFeeUsd} server={r.infrastructureUsd} net={r.netProfitUsd} /></div>
      <dl className="mt-4 grid gap-x-6 text-[14px] sm:grid-cols-2">{facts.map(([k, v]) => <div key={k} className="flex justify-between gap-4 border-t border-line py-2"><dt className="text-dim">{k}</dt><dd className="text-right">{v}</dd></div>)}</dl></div>
  );
}
