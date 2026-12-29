"use client";
import { type ReactNode, useState } from "react";
import { Empty, Note, Panel, Signed, SimulationTag } from "@/components/ui";
import { useData } from "@/lib/data";
import { amount, count, gwei, num, OUTCOME, pct, stamp, STRATEGY, usd } from "@/lib/format";
import type { Opportunity, Transaction } from "@/lib/types";

export default function History() {
  const { transactions: t, opportunities: o } = useData(), [open, setOpen] = useState<string | null>(null), [limit, setLimit] = useState(30), toggle = (id: string) => () => setOpen(open === id ? null : id);
  return (
    <div className="grid gap-6">
      <h1>Istoric</h1>
      <section aria-labelledby="tx"><h2 id="tx">Tranzacții trimise în rețea</h2>
        <div className="mt-3">{!t ? <Empty title="Se încarcă">Istoricul vine din baza de date.</Empty> : !t.length ? <Empty title="Nicio tranzacție trimisă">Aici apar numai tranzacții cu hash, confirmate prin receipt. Simulările sunt mai jos.</Empty> : <ul className="grid gap-3">{t.map((x) => <li key={x.hash}><Tx x={x} open={open === x.hash} toggle={toggle(x.hash)} /></li>)}</ul>}</div></section>
      <section aria-labelledby="op"><h2 id="op" className="flex flex-wrap items-center gap-2">Oportunități analizate <SimulationTag>estimări, nu profit</SimulationTag></h2>
        <div className="mt-1.5"><Note>Diferențele de preț care s-au apropiat de costuri, cu motivul deciziei. Atinge una pentru pașii parcurși.</Note></div>
        <div className="mt-3">{!o ? <Empty title="Se încarcă">Oportunitățile vin din baza de date.</Empty> : !o.length ? <Empty title="Nicio oportunitate încă">Motorul notează aici orice diferență de preț care acoperă măcar jumătate din gas.</Empty> : <><ul className="grid gap-3">{o.slice(0, limit).map((x) => <li key={x.id}><Op x={x} open={open === x.id} toggle={toggle(x.id)} /></li>)}</ul>{o.length > limit && <button type="button" onClick={() => setLimit(limit + 50)} className="mt-3 min-h-11 text-[14px] text-cyan underline-offset-4 hover:underline">Arată mai multe, din {count(o.length, "oportunitate", "oportunități")}</button>}</>}</div></section>
    </div>
  );
}
function Row({ title, at, path, value, text, open, toggle, tag, children }: { title: string; at: number; path: string; value: number; text: string; open: boolean; toggle: () => void; tag?: string; children: ReactNode }) {
  return <Panel><button type="button" onClick={toggle} aria-expanded={open} className="block w-full text-left"><span className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1"><span><span className="font-semibold">{title}</span>{tag && <span className="ml-2"><SimulationTag>{tag}</SimulationTag></span>} <span className="num ml-1 text-dim">{stamp(at)}</span></span><Signed value={value} text={text} className="font-semibold" /></span><span className="mt-1 block text-[14px] text-soft">{path}</span></button>{open && <div className="mt-4 text-[14px]">{children}</div>}</Panel>;
}
const Facts = ({ list }: { list: [string, string][] }) => <dl className="grid gap-x-8 sm:grid-cols-2">{list.map(([k, v]) => <div key={k} className="flex justify-between gap-4 border-t border-line py-2"><dt className="text-dim">{k}</dt><dd className="text-right">{v}</dd></div>)}</dl>;

function Tx({ x, open, toggle }: { x: Transaction; open: boolean; toggle: () => void }) {
  return (
    <Row title={OUTCOME[x.status] ?? x.status} tag={x.mode === "LIVE" ? undefined : "test"} at={x.submittedAt} path={x.path} value={x.netProfitUsd ?? 0} text={usd(x.netProfitUsd, true)} open={open} toggle={toggle}>
      <p className="num mb-3 !whitespace-normal break-all text-dim">{x.link ? <a href={x.link} target="_blank" rel="noreferrer" className="text-cyan underline-offset-4 hover:underline">{x.hash}</a> : x.hash}</p>
      <Facts list={[["Rețea", x.network], ["Suma împrumutată", amount(x.amount, x.asset)], ["Comision Aave", x.loanFee === null ? "necunoscut" : amount(x.loanFee, x.asset)], ["Gas consumat", num(x.gasUsed)], ["Prețul gasului", gwei(x.gasPriceGwei)], ["Gas plătit", usd(x.gasUsd)], ["Din care oferta pentru ordine", x.priorityFeeUsd == null ? "nu se aplică" : usd(x.priorityFeeUsd)], ["Profit brut", usd(x.grossProfitUsd, true)], ["Profit net", usd(x.netProfitUsd, true)], ["Regăsit în sold", x.balanceVerified === null ? "nu se aplică" : x.balanceVerified ? "da" : "nu"], ["Bloc", x.blockNumber === null ? "în așteptare" : String(x.blockNumber)]]} />
      {x.error && <p className="mt-2 text-loss-ink">{x.error}</p>}
    </Row>
  );
}
function Op({ x, open, toggle }: { x: Opportunity; open: boolean; toggle: () => void }) {
  return (
    <Row title={OUTCOME[x.status] ?? x.status} at={x.detectedAt} path={x.path} value={x.costs.netProfitUsd} text={usd(x.costs.netProfitUsd, true)} open={open} toggle={toggle}>
      <Facts list={[["Suma", amount(x.amount, x.asset)], ["Strategia", STRATEGY[x.strategy] ?? x.strategy], ["Scor de risc", `${x.risk.score} din 100`], ["Impact asupra prețului", pct(x.costs.priceImpactBps)], ["Taxe DEX, deja scăzute", usd(x.costs.dexFeesUsd)], ["Gas", usd(x.costs.gasCostUsd)], ["Oferta pentru ordine", usd(x.costs.priorityFeeUsd ?? 0)], ["Expunere MEV, cel mult", usd(x.costs.mevExposureUsd)], ["Bloc", String(x.blockNumber)]]} />
      <p className="border-t border-line pt-2 text-dim">Preț: {x.costs.priceSource}</p>
      {!!x.risk.reasons.length && <div className="mt-4"><p className="font-medium">De ce a fost respinsă</p><ul className="mt-1 list-disc pl-5 text-soft">{x.risk.reasons.map((r) => <li key={r}>{r}</li>)}</ul></div>}
      <p className="mt-4 font-medium">Pașii parcurși</p>
      <ol className="mt-1">{x.timeline.map((s, i) => <li key={i} className="grid grid-cols-1 gap-x-4 border-t border-line py-1.5 sm:grid-cols-[210px_minmax(0,1fr)]"><span className={s.ok ? "" : "text-loss-ink"}><span aria-hidden>{s.ok ? "✓" : "✕"}</span><span className="sr-only">{s.ok ? "trecut" : "picat"}</span> {s.step}</span><span className="min-w-0 text-soft [overflow-wrap:anywhere]">{s.detail}</span></li>)}</ol>
    </Row>
  );
}
