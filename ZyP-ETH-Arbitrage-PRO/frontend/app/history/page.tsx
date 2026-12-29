"use client";
import { useState } from "react";
import { Empty, Note, Panel, Signed, SimulationTag } from "@/components/ui";
import { useData } from "@/lib/data";
import { amount, MODE, num, OUTCOME, pct, short, stamp, STRATEGY, usd } from "@/lib/format";
import type { Opportunity, Transaction } from "@/lib/types";

export default function History() {
  const { transactions: t, opportunities: o } = useData(), [open, setOpen] = useState<string | null>(null);
  return (
    <div className="grid gap-5">
      <div><h1>Istoric</h1></div>
      <section aria-labelledby="tx"><h2 id="tx">Tranzacții trimise în rețea</h2>
        <div className="mt-3">{!t ? <Empty title="Se încarcă">Istoricul vine din baza de date.</Empty> : !t.length ? <Empty title="Nicio tranzacție trimisă">Simulările nu ajung în această listă. Aici apar numai tranzacții cu hash, confirmate prin receipt.</Empty> : <ul className="grid gap-3">{t.map((x) => <li key={x.hash}><Tx x={x} /></li>)}</ul>}</div></section>
      <section aria-labelledby="op"><h2 id="op" className="flex items-center gap-2">Oportunități analizate <SimulationTag>fără tranzacție</SimulationTag></h2>
        <div className="mt-1.5"><Note>Diferențele de preț care au trecut de comisionul Aave, cu motivul deciziei. Atinge un rând pentru pașii parcurși.</Note></div>
        <div className="mt-3">{!o ? <Empty title="Se încarcă">Oportunitățile vin din baza de date.</Empty> : !o.length ? <Empty title="Nicio oportunitate încă">Motorul notează aici orice diferență care se apropie de costul gasului.</Empty> : <ul className="grid gap-3">{o.slice(0, 100).map((x) => <li key={x.id}><Op x={x} open={open === x.id} toggle={() => setOpen(open === x.id ? null : x.id)} /></li>)}</ul>}</div></section>
    </div>
  );
}
function Tx({ x }: { x: Transaction }) {
  const facts: [string, string][] = [["Rețea", `${x.network}, ${MODE[x.mode]?.toLowerCase()}`], ["Suma împrumutată", amount(x.amount, x.asset)], ["Comision Aave", x.loanFee === null ? "necunoscut" : amount(x.loanFee, x.asset)], ["Gas consumat", num(x.gasUsed)], ["Prețul gasului", x.gasPriceGwei === null ? "necunoscut" : `${num(x.gasPriceGwei, 4)} gwei`], ["Profit brut", usd(x.grossProfitUsd, true)], ["Sold verificat", x.balanceVerified === null ? "nu se aplică" : x.balanceVerified ? "da" : "nu"], ["Bloc", x.blockNumber === null ? "în așteptare" : String(x.blockNumber)]];
  return <Panel><div className="flex flex-wrap items-baseline justify-between gap-2"><p className="font-semibold">{OUTCOME[x.status] ?? x.status} <span className="ml-1 font-normal text-dim">{stamp(x.submittedAt)}</span></p><Signed value={x.netProfitUsd ?? 0} text={usd(x.netProfitUsd, true)} className="font-semibold" /></div><p className="mt-1 text-[14px] text-soft">{x.path}</p><p className="num mt-1 break-all text-dim">{x.link ? <a href={x.link} target="_blank" rel="noreferrer" className="text-cyan underline-offset-4 hover:underline">{x.hash}</a> : x.hash}</p><dl className="mt-3 grid gap-x-6 text-[14px] sm:grid-cols-2">{facts.map(([k, v]) => <div key={k} className="flex justify-between gap-4 border-t border-line py-2"><dt className="text-dim">{k}</dt><dd className="text-right">{v}</dd></div>)}</dl>{x.error && <p className="mt-2 text-[14px] text-loss-ink">{x.error}</p>}</Panel>;
}
function Op({ x, open, toggle }: { x: Opportunity; open: boolean; toggle: () => void }) {
  return (
    <Panel><button type="button" onClick={toggle} aria-expanded={open} className="w-full text-left"><span className="flex flex-wrap items-baseline justify-between gap-2"><span className="font-semibold">{OUTCOME[x.status] ?? x.status} <span className="ml-1 font-normal text-dim">{stamp(x.detectedAt)}</span></span><Signed value={x.costs.netProfitUsd} text={usd(x.costs.netProfitUsd, true)} className="font-semibold" /></span><span className="mt-1 block text-[14px] text-soft">{x.path}</span></button>
      {open && <div className="mt-4 border-t border-line pt-3 text-[14px]">
        <dl className="grid gap-x-6 sm:grid-cols-2">{([["Suma", amount(x.amount, x.asset)], ["Strategia", STRATEGY[x.strategy] ?? x.strategy], ["Scor de risc", `${x.risk.score} din 100`], ["Impact asupra prețului", pct(x.costs.priceImpactBps)], ["Gas", usd(x.costs.gasCostUsd)], ["Expunere MEV", usd(x.costs.mevExposureUsd)], ["Bloc", String(x.blockNumber)], ["Sursa prețului", x.costs.priceSource]] as [string, string][]).map(([k, v]) => <div key={k} className="flex justify-between gap-4 border-b border-line py-2"><dt className="text-dim">{k}</dt><dd className="text-right">{v}</dd></div>)}</dl>
        {!!x.risk.reasons.length && <div className="mt-3"><p className="text-dim">De ce a fost respinsă</p><ul className="mt-1 list-disc pl-5">{x.risk.reasons.map((r) => <li key={r}>{r}</li>)}</ul></div>}
        <p className="mt-3 text-dim">Pașii parcurși</p><ol className="mt-1 grid gap-1.5">{x.timeline.map((s, i) => <li key={i} className="grid gap-x-3 sm:grid-cols-[190px_1fr]"><span className={s.ok ? "" : "text-loss-ink"}>{s.ok ? "✓" : "✕"} {s.step}</span><span className="break-words text-soft">{s.detail}</span></li>)}</ol>
        <p className="num mt-3 text-dim">{short(x.id)}</p>
      </div>}
    </Panel>
  );
}
