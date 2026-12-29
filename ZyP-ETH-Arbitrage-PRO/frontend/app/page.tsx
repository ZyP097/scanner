"use client";
import Link from "next/link";
import { useMemo } from "react";
import { Chart } from "@/components/Chart";
import { Ruler } from "@/components/Ruler";
import { Empty, Fact, Note, Panel, SimulationTag, State } from "@/components/ui";
import { useData } from "@/lib/data";
import { amount, compact, EVENT, gwei, num, pct, span, stamp, STRATEGY, usd } from "@/lib/format";

const STATUS: [string, string][] = [["bot", "Bot"], ["network", "Rețeaua Arbitrum"], ["aave", "Aave"], ["uniswap", "Uniswap"], ["camelot", "Camelot"], ["rpc", "Conexiune RPC"], ["ai", "Analizator AI"], ["scanner", "Scanner"], ["live", "Execuție live"], ["database", "Baza de date"], ["redis", "Redis"], ["telegram", "Telegram"]];
const signedPct = (v: number) => pct(v, true);

export default function Now() {
  const { overview: o, market, analytics: a, events, source } = useData(), past = source === "snapshot", best = market?.[0], points = useMemo(() => (a?.market ?? []).filter((m) => m.bestNetBps !== null).map((m) => ({ at: m.at, value: m.bestNetBps! })), [a]);
  if (!o) return <Empty title="Se încarcă starea motorului">Datele apar aici imediat ce motorul răspunde.</Empty>;
  return (
    <div className="grid gap-5">
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
        <div className="grid content-start gap-5">
        <Panel>
          {best ? (<>
            <h1>{best.status === "PROFITABILA" ? (past ? "Un traseu trecea de prag" : "Un traseu trece de pragul tău") : best.status === "SUB PRAG" ? (past ? "Un traseu ieșea pe plus, dar prea puțin" : "Un traseu iese pe plus, dar prea puțin") : past ? "Niciun traseu nu acoperea costurile" : "Niciun traseu nu acoperă costurile"}</h1>
            <p className="mt-1.5 text-soft">{past ? `La ultima rulare, ${stamp(best.updatedAt)}, cel mai bun era` : "Cel mai bun acum:"} {best.path}. Sumă împrumutată: {amount(best.amount, best.assetSymbol)}. Strategie: {STRATEGY[best.strategy]?.toLowerCase() ?? best.strategy}.</p>
            <div className="mt-6"><Ruler gross={best.grossProfitUsd} loanFee={best.flashLoanFeeUsd} gas={best.estimatedGasUsd ?? 0} bid={best.priorityFeeUsd} server={best.infrastructureUsd} net={best.netProfitUsd} /></div>
            <Link href="/scanner" className="mt-2 inline-flex min-h-11 items-center text-[14px] text-cyan underline-offset-4 hover:underline">Vezi toate traseele comparate</Link>
          </>) : (<><h1>Piața se citește</h1><p className="mt-2 text-soft">Primele cotații exacte apar în câteva secunde de la pornire.</p></>)}
        </Panel>
      <Panel>
        <h2>Bani reali</h2>
        <dl className="mt-3 grid grid-cols-2 gap-5 sm:grid-cols-4"><Fact label="Profit realizat">{usd(a?.live.realizedProfitUsd ?? 0)}</Fact><Fact label="Tranzacții reușite">{num(a?.live.successful ?? 0)}</Fact><Fact label="Tranzacții eșuate">{num(a?.live.failed ?? 0)}</Fact><Fact label="Gas plătit">{usd(a?.live.gasUsd ?? 0)}</Fact></dl>
        {!a?.live.successful && <div className="mt-3"><Note>Modul live nu a fost pornit niciodată, deci nu există profit real. Cifrele de mai jos sunt simulări.</Note></div>}
      </Panel>
        </div>
        <Panel>
          <h2>{past ? "Starea la ultima rulare" : "Starea sistemului"}</h2>
          <dl className="mt-3 grid grid-cols-1 gap-x-8 sm:grid-cols-2 lg:grid-cols-1">{STATUS.map(([k, label]) => <div key={k} className="flex items-center justify-between gap-3 border-t border-line py-[7px] text-[14px]"><dt className="text-soft">{label}</dt><dd><State value={o.status[k] ?? "NECUNOSCUT"} /></dd></div>)}</dl>
          <p className="mt-3 border-t border-line pt-3 text-[13px] text-dim">{past ? "A funcționat" : "Funcționează de"} {span(o.uptimeSeconds * 1000)}. {o.addresses ? `${o.addresses.confirmed} din ${o.addresses.total} verificări ale adreselor oficiale confirmate pe rețea.` : ""}</p>
        </Panel>
      </div>

      <Panel>
        <h2 className="flex items-center gap-2">Ce a văzut motorul <SimulationTag /></h2>
        <dl className="mt-3 grid grid-cols-2 gap-5 sm:grid-cols-4">
          <Fact label="Fonduri urmărite">{num(o.scanner.pools)}</Fact><Fact label="Scanări" hint={`una la ${span(o.uptimeSeconds && o.scanner.scans ? (o.uptimeSeconds * 1000) / o.scanner.scans : null)}`}>{num(o.scanner.scans)}</Fact>
          <Fact label="Trasee verificate exact">{num(o.scanner.candidates)}</Fact><Fact label="Oportunități înregistrate" hint={a ? `${num(a.simulation.passedAllChecks)} au trecut toate verificările` : undefined}>{num(a?.simulation.opportunities ?? o.scanner.opportunities)}</Fact>
          <Fact label="Disponibil la Aave" hint={Object.entries(o.aaveLiquidity).map(([k, v]) => `${num(v)} ${k}`).join(", ")}>{compact(Object.entries(o.aaveLiquidity).reduce((s, [k, v]) => s + v * (o.prices.find((p) => p.symbol === k)?.usd ?? 0), 0))}</Fact>
          <Fact label="Prețul ETH" hint="Chainlink">{usd(o.prices.find((p) => p.symbol === "WETH")?.usd)}</Fact><Fact label="Prețul gasului">{gwei(o.gas.gwei)}</Fact><Fact label="Durata unei citiri">{span(o.scanner.scanMs)}</Fact>
        </dl>
      </Panel>

      <Chart title="Cât lipsește până la profit" note="Rezultatul celui mai bun traseu din fiecare minut, ca procent din suma împrumutată, după toate costurile. Simulat." points={points} kind="zero" format={signedPct} empty="Se adaugă o valoare pe minut cât timp motorul rulează." />

      <Panel>
        <h2>Ultimele evenimente</h2>
        {events?.length ? <ul className="mt-2">{events.slice(0, 8).map((e, i) => <li key={i} className="grid gap-x-4 border-t border-line py-2.5 text-[14px] sm:grid-cols-[132px_170px_minmax(0,1fr)]"><span className="num text-dim">{stamp(e.at)}</span><span className={`font-medium ${e.severity === "critical" ? "text-loss-ink" : ""}`}>{EVENT[e.type] ?? e.type}</span><span className="min-w-0 text-soft [overflow-wrap:anywhere]">{e.message}</span></li>)}</ul> : <p className="mt-2 text-soft">Niciun eveniment înregistrat.</p>}
      </Panel>
    </div>
  );
}
